import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qs } from './api.ts';
import { Many2One } from './fields.tsx';

export function Login() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr('');
    try { await api('POST', '/login', { login, password }); qc.clear(); nav('/'); } catch (e) { setErr((e as Error).message); }
  };
  return (
    <div className="grid min-h-full place-items-center bg-pane p-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded border border-line bg-white p-6 shadow">
        <h1 className="text-center text-xl font-semibold">Cargo ERP – Agency</h1>
        <label className="block"><span className="font-semibold">Login</span><input autoFocus className="inp mt-1" value={login} onChange={(e) => setLogin(e.target.value)} autoComplete="username" /></label>
        <label className="block"><span className="font-semibold">Password</span><input type="password" className="inp mt-1" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" /></label>
        {err && <div className="rounded bg-red-50 p-2 text-red-800" role="alert">{err}</div>}
        <button className="btn btn-primary w-full justify-center py-2">Log in</button>
      </form>
    </div>
  );
}

type ReportData = { title: string; filters: { name: string; label: string; type: 'date' | 'm2o' | 'sel'; relation?: string; options?: [string, string][]; required?: boolean; domain?: any }[]; columns: { key: string; label: string; type?: string }[]; rows: any[] };

export function ReportPage({ name }: { name: string }) {
  const [params, setParams] = useState<Record<string, any>>({});
  const [applied, setApplied] = useState<Record<string, string>>({});
  const { data, error, isFetching } = useQuery({ queryKey: ['report', name, applied], queryFn: () => api<ReportData>('GET', `/report/${name}?${qs(applied)}`) });
  const cell = (c: ReportData['columns'][0], v: any) => {
    if (v === null || v === undefined || v === '') return '';
    if (c.type === 'money') return Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    if (c.type === 'date') return String(v).slice(0, 10);
    return String(v);
  };
  const exportCsv = () => {
    if (!data) return;
    const esc = (s: unknown) => `"${String(s ?? '').replace(/"/g, '""')}"`;
    const csv = [data.columns.map((c) => esc(c.label)).join(','), ...data.rows.map((r) => data.columns.map((c) => esc(r[c.key])).join(','))].join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['ï»¿' + csv], { type: 'text/csv' })); a.download = `${name}.csv`; a.click();
  };
  const run = () => setApplied(Object.fromEntries(Object.entries(params).map(([k, v]) => [k, Array.isArray(v) ? String(v[0]) : v]).filter(([, v]) => v)));
  return (
    <div className="p-4">
      <div className="no-print mb-3 flex flex-wrap items-end gap-3">
        <h2 className="mr-auto text-[17px] font-semibold">{data?.title ?? 'Report'}</h2>
        {data?.filters.map((f) => (
          <label key={f.name} className="w-48">
            <span className="text-[12px] font-semibold text-muted">{f.label}{f.required ? ' *' : ''}</span>
            {f.type === 'date' ? <input type="date" className="inp" value={params[f.name] ?? ''} onChange={(e) => setParams({ ...params, [f.name]: e.target.value })} />
              : f.type === 'sel' ? <select className="inp" value={params[f.name] ?? ''} onChange={(e) => setParams({ ...params, [f.name]: e.target.value })}><option value="">All</option>{f.options!.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                : <Many2One relation={f.relation!} domain={f.domain} value={params[f.name] ?? null} onChange={(v) => setParams({ ...params, [f.name]: v })} />}
          </label>
        ))}
        <button className="btn btn-primary" onClick={run}>Apply</button>
        <button className="btn" onClick={() => window.print()}>Print</button>
        <button className="btn" onClick={exportCsv}>Export CSV</button>
      </div>
      {error && <div className="mb-3 rounded bg-red-50 p-3 text-red-800">{(error as Error).message}</div>}
      <div className={`overflow-auto rounded border border-line ${isFetching ? 'opacity-60' : ''}`}>
        <table className="list">
          <thead><tr>{data?.columns.map((c) => <th key={c.key} className={c.type === 'money' || c.type === 'int' ? 'text-right' : ''}>{c.label}</th>)}</tr></thead>
          <tbody>
            {data?.rows.map((r, i) => (
              <tr key={i} className={r._style === 'group' ? 'bg-[#eef2f7] font-semibold' : r._style === 'total' ? 'border-t-2 border-[#adb5bd] font-bold' : ''}>
                {data.columns.map((c) => <td key={c.key} className={c.type === 'money' || c.type === 'int' ? 'text-right tabular-nums' : ''}>{cell(c, r[c.key])}</td>)}
              </tr>
            ))}
            {data && !data.rows.length && <tr><td colSpan={data.columns.length} className="py-8 text-center text-muted">No data for these filters.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function Reconcile() {
  const [partner, setPartner] = useState<any>(null);
  const [type, setType] = useState('asset_receivable');
  const [sel, setSel] = useState<number[]>([]);
  const [msg, setMsg] = useState('');
  const domain = [['reconciled', '=', false], ['parent_state', '=', 'posted'], ['account_id.account_type', '=', type], ...(partner ? [['partner_id', '=', partner[0]]] : [])];
  const { data, refetch } = useQuery({ queryKey: ['reconcile', partner?.[0], type], queryFn: () => api('GET', `/m/account.move.line?${qs({ domain, order: 'date', limit: 500, fields: 'date,move_id,partner_id,name,account_id,debit,credit,amount_residual' })}`) });
  const rows: any[] = (data?.rows ?? []).filter((r: any) => Math.abs(r.amount_residual ?? 0) > 0.005);
  const toggle = (id: number) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id].slice(-2)));
  const go = async () => {
    setMsg('');
    try { await api('POST', `/m/account.move.line/${sel[0]}/do/action_reconcile_with`, { other_id: sel[1] }); setSel([]); refetch(); setMsg('Reconciled.'); } catch (e) { setMsg((e as Error).message); }
  };
  return (
    <div className="p-4">
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <h2 className="mr-auto text-[17px] font-semibold">Reconciliation</h2>
        <label className="w-60"><span className="text-[12px] font-semibold text-muted">Partner</span><Many2One relation="res.partner" value={partner} onChange={setPartner} /></label>
        <select className="inp w-40" value={type} onChange={(e) => setType(e.target.value)} aria-label="Account type"><option value="asset_receivable">Receivable</option><option value="liability_payable">Payable</option></select>
        <button className="btn btn-primary" disabled={sel.length !== 2} onClick={go}>Reconcile selected (2)</button>
      </div>
      {msg && <div className="mb-2 rounded bg-[#e7f0fb] p-2">{msg}</div>}
      <table className="list">
        <thead><tr><th /><th>Date</th><th>Entry</th><th>Partner</th><th>Label</th><th className="text-right">Debit</th><th className="text-right">Credit</th><th className="text-right">Open</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.id} className={sel.includes(r.id) ? 'bg-[#e7f0fb]' : ''} onClick={() => toggle(r.id)}>
            <td><input type="checkbox" checked={sel.includes(r.id)} readOnly aria-label="Select line" /></td><td>{r.date}</td><td>{r.move_id?.[1]}</td><td>{r.partner_id?.[1]}</td><td>{r.name}</td>
            <td className="text-right">{r.debit ? r.debit.toFixed(2) : ''}</td><td className="text-right">{r.credit ? r.credit.toFixed(2) : ''}</td><td className="text-right">{Number(r.amount_residual).toFixed(2)}</td>
          </tr>))}
          {!rows.length && <tr><td colSpan={8} className="py-8 text-center text-muted">Nothing open to reconcile.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

/** Administration › Freight Masters › JSON Spec Importer: reads a file made by a specification's "Export JSON" action. */
export function JsonSpecImport() {
  const nav = useNavigate();
  const [file, setFile] = useState<File | null>(null);
  const [msg, setMsg] = useState('');
  const go = async () => {
    if (!file) return;
    setMsg('');
    try {
      const { ids } = await api<{ ids: number[] }>('POST', '/json-spec/import', { content: await file.text() });
      nav(ids.length === 1 ? `/m/product.json.specification/${ids[0]}` : '/m/product.json.specification');
    } catch (e) { setMsg((e as Error).message); }
  };
  return (
    <div className="p-4">
      <div className="max-w-xl rounded border border-line bg-white shadow-sm">
        <h2 className="border-b border-line px-4 py-3 text-[17px] font-semibold">JSON Spec Importer</h2>
        <div className="px-4 py-4">
          <label className="flex items-center gap-4"><span className="w-40 font-semibold">Exported File</span>
            <input type="file" accept=".json,application/json" aria-label="Exported File" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
          {msg && <div className="mt-3 rounded bg-[#fbe9e7] p-2 text-[#a12]">{msg}</div>}
        </div>
        <div className="flex gap-2 border-t border-line px-4 py-3">
          <button className="btn btn-primary" disabled={!file} onClick={go}>Import</button>
          <button className="btn" onClick={() => nav(-1)}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
