import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, money, qs, type MenuItem } from './api.ts';
import { useMeta } from './App.tsx';
import { SearchBar, emptySearch, searchDomain, type SearchState } from './search.tsx';
import { Many2One } from './fields.tsx';

type Card = {
  id: number; name: string; type: 'sale' | 'purchase' | 'bank' | 'cash' | 'general'; color: number;
  draft?: [number, number]; unpaid?: [number, number]; late?: [number, number]; graph?: { label: string; value: number; past: boolean }[];
  balance?: number; last_statement?: number | null; to_reconcile?: number; line?: { x: string; y: number }[];
};
/** Odoo's kanban colour indexes (0 = none) */
const PALETTE = ['transparent', '#F06050', '#F4A460', '#F7CD1F', '#6CC1ED', '#814968', '#EB7E7F', '#2C8397', '#475577', '#D6145F', '#30C381', '#9365B8'];
const linkCls = 'text-primary hover:underline';

function useMenuLinks() {
  const meta = useMeta();
  const nav = useNavigate();
  const { menuId } = useParams();
  const leaf = (pred: (m: MenuItem) => boolean, items: MenuItem[] = meta.menu): MenuItem | undefined => {
    for (const m of items) { if (pred(m)) return m; const r = m.children && leaf(pred, m.children); if (r) return r; }
  };
  return {
    moves: (t: string) => leaf((m) => m.model === 'account.move' && m.ctx?.move_type === t),
    pays: (t: string) => leaf((m) => m.model === 'account.payment' && m.ctx?.partner_type === t),
    stmt: leaf((m) => m.model === 'account.bank.statement'),
    items: leaf((m) => m.model === 'account.move.line'),
    analysis: leaf((m) => m.report === 'invoice_analysis'),
    go: (m: MenuItem | undefined, tail = '') => m && nav(`/action/${m.id}${tail}`),
    /** new record opened from the dashboard: breadcrumb "Accounting Dashboard / New", the card's journal preset */
    create: (model: string, ctx: Record<string, unknown>) => nav(`/action/${menuId}/m/${model}/new?ctx=${encodeURIComponent(JSON.stringify(ctx))}`),
    open: (model: string, id: number) => nav(`/action/${menuId}/m/${model}/${id}`),
    reconcile: (journal: number) => nav(`/action/${menuId}/bankrec/${journal}`),
  };
}

/** Accounting › Dashboard: one card per journal, as in the source's journal dashboard. */
export function JournalDashboard() {
  const meta = useMeta();
  const L = useMenuLinks();
  const [search, setSearch] = useState<SearchState>({ ...emptySearch, filters: ['Favorites'] });
  const [bankFor, setBankFor] = useState<Card | null>(null);
  const [menuFor, setMenuFor] = useState<number | null>(null);
  const { data, refetch } = useQuery({ queryKey: ['journal-dashboard'], queryFn: () => api<Card[]>('GET', '/journal-dashboard') });
  const domain = searchDomain(meta.models['account.journal'], search, meta.user.id);
  const ids = useQuery({ queryKey: ['journal-dashboard-ids', domain, search.text], queryFn: () => api<{ rows: { id: number }[] }>('GET', `/m/account.journal?${qs({ domain, q: search.text, fields: 'id', limit: 500 })}`) });
  const shown = (data ?? []).filter((c) => !ids.data || ids.data.rows.some((r) => r.id === c.id));
  return (
    <div className="p-4" onClick={() => setMenuFor(null)}>
      <div className="mb-3 flex flex-wrap items-start gap-3">
        <h2 className="mr-auto text-[17px] font-semibold">Accounting Dashboard</h2>
        <div className="flex flex-col items-end gap-1">
          <SearchBar model="account.journal" value={search} onChange={setSearch} />
          <span className="text-muted">{shown.length ? `1-${shown.length} / ${shown.length}` : '0 / 0'}</span>
        </div>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {shown.map((c) => <JournalCard key={c.id} c={c} L={L} menuOpen={menuFor === c.id} toggleMenu={() => setMenuFor(menuFor === c.id ? null : c.id)} onConnect={() => setBankFor(c)} />)}
      </div>
      {bankFor && <BankAccountDialog journal={bankFor} onClose={(done) => { setBankFor(null); if (done) refetch(); }} />}
    </div>
  );
}

function JournalCard({ c, L, menuOpen, toggleMenu, onConnect }: { c: Card; L: ReturnType<typeof useMenuLinks>; menuOpen: boolean; toggleMenu: () => void; onConnect: () => void }) {
  const sale = c.type === 'sale', purchase = c.type === 'purchase', liquid = c.type === 'bank' || c.type === 'cash';
  const doc = L.moves(sale ? 'out_invoice' : purchase ? 'in_invoice' : 'entry');
  const word = sale ? 'Invoices' : 'Bills';
  const newDoc = (t: string) => L.create('account.move', { move_type: t, journal_id: c.id });
  const newStatement = () => L.create('account.bank.statement', { journal_id: c.id });
  const stat = (n: number, label: string, amt: number, filter: string) => (
    <div key={label} className="flex justify-between gap-4"><button className={`text-left ${linkCls}`} onClick={() => L.go(doc, `?filters=${encodeURIComponent(filter)}`)}>{n} {label}</button><span>{money(amt)}</span></div>
  );
  // the card's ⋮ menu, by journal type (View / New / Reconciliation / Reporting)
  const menu: [string, [string, () => void][]][] = sale || purchase
    ? [['View', [[word, () => L.go(doc)], [sale ? 'Credit Notes' : 'Refunds', () => L.go(L.moves(sale ? 'out_refund' : 'in_refund'))], ['Payments', () => L.go(L.pays(sale ? 'customer' : 'supplier'))], ['Journal Items', () => L.go(L.items)]]],
      ['New', [[sale ? 'Invoice' : 'Bill', () => newDoc(sale ? 'out_invoice' : 'in_invoice')], [sale ? 'Credit Note' : 'Refund', () => newDoc(sale ? 'out_refund' : 'in_refund')]]],
      ['Reporting', [[sale ? 'Invoices Analysis' : 'Bills Analysis', () => L.go(L.analysis)]]]]
    : liquid
      ? [['View', [['Statements', () => L.go(L.stmt)], ['Customer Payments', () => L.go(L.pays('customer'))], ['Vendor Payments', () => L.go(L.pays('supplier'))], ['Journal Items', () => L.go(L.items)]]],
        ['New', [['Transaction', newStatement], ['Customer Payment', () => L.create('account.payment', { journal_id: c.id, partner_type: 'customer', payment_type: 'inbound' })],
          ['Vendor Payment', () => L.create('account.payment', { journal_id: c.id, partner_type: 'supplier', payment_type: 'outbound' })]]],
        ...(c.to_reconcile ? [['Reconciliation', [['Reconcile', () => L.reconcile(c.id)]]] as [string, [string, () => void][]]] : [])]
      : [['View', [['Journal Entries', () => L.go(doc)], ['Journal Items', () => L.go(L.items)]]], ['New', [['Journal Entry', () => newDoc('entry')]]]];
  const max = Math.max(1, ...(c.graph ?? []).map((g) => Math.abs(g.value)));
  return (
    <div className="relative flex min-h-[130px] flex-col rounded-sm border border-line border-l-4 bg-white shadow-sm" style={{ borderLeftColor: PALETTE[c.color] ?? 'transparent' }}>
      <div className="flex items-start px-4 pt-3">
        <button className={`mr-auto text-left text-[16px] ${linkCls}`} onClick={() => (liquid ? L.go(L.stmt) : L.go(doc))}>{c.name}</button>
        <button className="px-1 text-[16px] leading-none" aria-label="Journal menu" onClick={(e) => { e.stopPropagation(); toggleMenu(); }}>⋮</button>
        {menuOpen && (
          <div className="absolute right-2 top-9 z-20 grid min-w-[360px] grid-cols-3 gap-3 rounded border border-line bg-white p-3 text-[13px] shadow-lg" onClick={(e) => e.stopPropagation()}>
            {menu.map(([title, links]) => (
              <div key={title}><div className="mb-1 font-semibold uppercase text-muted">{title}</div>
                {links.map(([label, fn]) => <button key={label} className={`block text-left ${linkCls}`} onClick={fn}>{label}</button>)}</div>
            ))}
            <div className="col-span-3 border-t border-line pt-2"><Link className={linkCls} to={`/m/account.journal/${c.id}`}>Configuration</Link></div>
          </div>
        )}
      </div>
      <div className="grid grid-cols-2 gap-4 px-4 py-3">
        <div className="flex flex-col items-start gap-1">
          {sale && <button className="btn btn-primary" onClick={() => newDoc('out_invoice')}>New Invoice</button>}
          {purchase && <><button className="btn btn-primary" onClick={() => newDoc('in_invoice')}>Upload</button><button className={linkCls} onClick={() => newDoc('in_invoice')}>Create Manually</button></>}
          {c.type === 'general' && <button className="btn btn-primary" onClick={() => newDoc('entry')}>New Entry</button>}
          {liquid && c.to_reconcile ? <button className="btn btn-primary" onClick={() => L.reconcile(c.id)}>Reconcile {c.to_reconcile} Items</button> : null}
          {c.type === 'bank' && (c.to_reconcile ? <button className={linkCls} onClick={onConnect}>Connect</button> : <button className="btn btn-primary" onClick={onConnect}>Connect</button>)}
          {c.type === 'cash' && !c.to_reconcile && <button className="btn btn-primary" onClick={newStatement}>New Transaction</button>}
          {c.type === 'bank' && <span><button className={linkCls} onClick={newStatement}>Create</button> or <button className={linkCls} onClick={() => L.go(L.stmt)}>Import (OCA)</button> Statements</span>}
        </div>
        <div className="text-[13px]">
          {c.draft && [stat(c.draft[0], `${word} to Validate`, c.draft[1], 'Draft'), stat(c.unpaid![0], sale ? 'Unpaid Invoices' : 'Bills to Pay', c.unpaid![1], 'Unpaid'), stat(c.late![0], `Late ${word}`, c.late![1], 'Overdue')]}
          {c.balance !== undefined && <>
            <div className="flex justify-between gap-4"><span>Balance in GL</span><span>{money(c.balance)}</span></div>
            {c.last_statement != null && <div className="flex justify-between gap-4"><span>Latest Statement</span><span>{money(c.last_statement)}</span></div>}
          </>}
        </div>
      </div>
      {c.graph && (
        <div className="mt-auto px-1 pb-1">
          <div className="flex h-16 items-end">
            {c.graph.map((g, i) => <div key={g.label} className={`flex h-full flex-1 items-end px-1 ${i ? 'border-l border-[#e6e6e6]' : ''}`}>
              <div className="w-full" title={money(g.value)} style={{ height: `${(Math.abs(g.value) / max) * 100}%`, background: g.past ? '#cbbcc9' : '#c4d9ea' }} /></div>)}
          </div>
          <div className="flex border-t border-[#e6e6e6] pt-1 text-center text-[11px] text-muted">{c.graph.map((g) => <div key={g.label} className="flex-1">{g.label}</div>)}</div>
        </div>
      )}
      {c.line && <LineGraph points={c.line} />}
    </div>
  );
}

/** The "Bank: Balance" area graph of bank and cash cards. */
function LineGraph({ points }: { points: { x: string; y: number }[] }) {
  const W = 400, H = 40, ys = points.map((p) => p.y), lo = Math.min(...ys), hi = Math.max(...ys);
  const xy = points.map((p, i) => [(i / (points.length - 1)) * W, hi === lo ? H / 2 : H - ((p.y - lo) / (hi - lo)) * (H - 4) - 2]);
  const path = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  return (
    <svg className="mt-auto block w-full" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" height={H} aria-label="Balance over the last 30 days">
      <title>{points.map((p) => `${p.x}: ${money(p.y)}`).join('\n')}</title>
      <path d={`${path} L${W},${H} L0,${H} Z`} fill="#dccfda" />
      <path d={path} fill="none" stroke="#875a7b" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** Dashboard › Connect: "Create a Bank Account" (account number, bank, BIC, journal to link). */
function BankAccountDialog({ journal, onClose }: { journal: Card; onClose: (done: boolean) => void }) {
  const [acc, setAcc] = useState(''), [bank, setBank] = useState<any>(null), [bic, setBic] = useState(''), [jr, setJr] = useState<any>([journal.id, journal.name]);
  const [err, setErr] = useState('');
  const create = async () => {
    setErr('');
    try { await api('POST', '/journal-dashboard/bank-account', { acc_number: acc, bank_id: bank?.[0], bank_bic: bic || undefined, journal_id: jr?.[0] }); onClose(true); } catch (e) { setErr((e as Error).message); }
  };
  const row = (label: string, el: React.ReactNode) => <label className="grid grid-cols-[160px_260px] items-center gap-3"><span className="font-semibold">{label}</span>{el}</label>;
  return (
    <div className="fixed inset-0 z-40 flex items-start justify-center bg-black/40 pt-16" onClick={() => onClose(false)}>
      <div className="w-full max-w-4xl rounded bg-white shadow-xl" role="dialog" aria-label="Create a Bank Account" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center border-b border-line px-4 py-3"><h3 className="mr-auto text-[18px] text-primary">Create a Bank Account</h3><button aria-label="Close" onClick={() => onClose(false)}>×</button></div>
        <div className="flex flex-col gap-2 px-6 py-5">
          {row('Account Number', <input className="inp" placeholder="e.g BE15001559627230" value={acc} onChange={(e) => setAcc(e.target.value)} />)}
          {row('Bank', <Many2One relation="res.bank" value={bank} onChange={setBank} placeholder="e.g Bank of America" />)}
          {row('Bank Identifier Code', <input className="inp" placeholder="e.g GEBABEBB" value={bic} onChange={(e) => setBic(e.target.value)} />)}
          <div className="mt-3 flex items-start gap-3">
            <span className="w-[160px] font-semibold">Journal</span>
            <div className="w-[260px]"><Many2One relation="account.journal" value={jr} onChange={setJr} domain={[['type', '=', 'bank']]} /></div>
            <span className="max-w-md text-[13px] text-muted">Leave empty to create a new journal for this bank account, or select a journal to link it with the bank account.</span>
          </div>
          {err && <div className="rounded bg-red-50 p-2 text-red-800" role="alert">{err}</div>}
        </div>
        <div className="flex gap-2 border-t border-line px-4 py-3"><button className="btn btn-primary" onClick={create}>Create</button><button className="btn" onClick={() => onClose(false)}>Cancel</button></div>
      </div>
    </div>
  );
}

// ---------------- bank reconciliation: Dashboard › Reconcile N Items ----------------
type StLine = { id: number; date: string; payment_ref: string; amount: number; partner_id: number | null; partner_name: string | null; statement: string };
const us = (d?: string | null) => { if (!d) return ''; const [y, m, dd] = d.slice(0, 10).split('-'); return `${m}/${dd}/${y}`; };
const code = (acc: any) => String(acc?.[1] ?? '').split(' ')[0];

export function BankRec() {
  const { journal, menuId } = useParams();
  const [done, setDone] = useState(0);
  const [q, setQ] = useState('');
  const { data, refetch } = useQuery({ queryKey: ['bank-rec', journal], queryFn: () => api<{ journal: { id: number; name: string; account_code: string }; lines: StLine[] }>('GET', `/bank-rec/${journal}`) });
  const total = (data?.lines.length ?? 0) + done;
  const lines = (data?.lines ?? []).filter((l) => !q || `${l.payment_ref} ${l.partner_name ?? ''} ${l.amount}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="p-4">
      <div className="mb-3 flex flex-wrap items-start gap-3">
        <div className="mr-auto text-[18px] text-[#495057]"><Link to={`/action/${menuId}`} className="text-primary hover:underline">Accounting Dashboard</Link> / {data?.journal.name}</div>
        <div className="flex w-full max-w-xl flex-col gap-1">
          <input className="inp" placeholder="Search..." value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search statement lines" />
          <div className="h-3 rounded bg-[#e9ecef]" title={`${done} / ${total}`}><div className="h-3 rounded bg-primary text-[10px] text-white" style={{ width: total ? `${(done / total) * 100}%` : 0 }} /></div>
          <span className="text-[12px] text-muted">{done} / {total}</span>
        </div>
      </div>
      <div className="mx-auto max-w-[1400px] rounded border border-line bg-white p-6 shadow-sm">
        {data && !data.lines.length && <div className="py-8 text-center text-muted">Congrats, you're all done! Nothing to reconcile in this journal.</div>}
        {lines.map((l) => <RecLine key={l.id} line={l} accountCode={data!.journal.account_code} onDone={() => { setDone((d) => d + 1); refetch(); }} />)}
      </div>
    </div>
  );
}

function RecLine({ line, accountCode, onDone }: { line: StLine; accountCode: string; onDone: () => void }) {
  const [partner, setPartner] = useState<any>(line.partner_id ? [line.partner_id, line.partner_name] : null);
  const [picked, setPicked] = useState<any[]>([]);
  const [manual, setManual] = useState<{ account: any; name: string; balance: number }[]>([]);
  const [tab, setTab] = useState<'partner' | 'misc' | 'manual'>('partner');
  const [q, setQ] = useState(''), [limit, setLimit] = useState(15), [err, setErr] = useState('');
  const [mAcc, setMAcc] = useState<any>(null), [mName, setMName] = useState(line.payment_ref ?? ''), [mAmt, setMAmt] = useState('');
  const AR = ['asset_receivable', 'liability_payable'];
  const domain = [['reconciled', '=', false], ['parent_state', '=', 'posted'], ['account_id.reconcile', '=', true], ['amount_residual', '!=', 0],
    ...(picked.length ? [['id', 'not in', picked.map((p) => p.id)]] : []),
    ...(tab === 'partner' ? [['account_id.account_type', 'in', AR], ...(partner ? [['partner_id', '=', partner[0]]] : [])] : [['account_id.account_type', 'not in', AR]])];
  const cand = useQuery({ enabled: tab !== 'manual', queryKey: ['bankrec-cand', line.id, tab, partner?.[0], q, limit, picked.length],
    queryFn: () => api<{ rows: any[]; total: number }>('GET', `/m/account.move.line?${qs({ domain, q, limit, order: 'date', fields: 'account_id,date,move_id,name,amount_residual,partner_id' })}`) });
  // what the counterpart lines still have to cover (balance = debit - credit), as the server will book it
  let need = -line.amount;
  for (const p of picked) { let bal = -p.amount_residual; if (Math.sign(bal) === Math.sign(need) && Math.abs(bal) > Math.abs(need)) bal = need; need = Math.round((need - bal) * 100) / 100; }
  for (const m of manual) need = Math.round((need - m.balance) * 100) / 100;
  const amt = (v: number, side: 'dr' | 'cr') => (side === 'dr' ? v > 0 : v < 0) ? money(Math.abs(v)) : '';
  const validate = async () => {
    setErr('');
    try { await api('POST', '/bank-rec/validate', { line_id: line.id, partner_id: partner?.[0] ?? null, counterparts: picked.map((p) => p.id), manual: manual.map((m) => ({ account_id: m.account[0], name: m.name, balance: m.balance })) }); onDone(); }
    catch (e) { setErr((e as Error).message); }
  };
  const row = (cells: React.ReactNode[], cls = '', onClick?: () => void, key?: string | number) => (
    <tr key={key} className={`${cls} ${onClick ? 'cursor-pointer hover:bg-[#f2f2f2]' : ''}`} onClick={onClick}>{cells.map((c, i) => <td key={i} className={`px-2 py-1 ${i >= 3 ? 'text-right' : ''}`}>{c}</td>)}</tr>
  );
  return (
    <div className="mb-8">
      <div className="mb-2 flex items-center gap-2">
        <div className="w-64"><Many2One relation="res.partner" value={partner} onChange={(v) => { setPartner(v); setPicked([]); }} placeholder="Partner" /></div>
        <button className="btn ml-auto" onClick={validate}>Validate</button>
      </div>
      {err && <div className="mb-2 rounded bg-red-50 p-2 text-red-800" role="alert">{err}</div>}
      <table className="w-full border-collapse text-[14px]">
        <tbody>
          {row([accountCode, us(line.date), `${line.payment_ref ?? ''}${line.statement ? ` (${line.statement})` : ''}`, amt(line.amount, 'dr'), amt(line.amount, 'cr')], 'bg-[#f0f0f0]')}
          {picked.map((p) => row([code(p.account_id), us(p.date), `${p.move_id?.[1] ?? ''}: ${p.name ?? ''}`, amt(-p.amount_residual, 'dr'), amt(-p.amount_residual, 'cr')], '', () => setPicked(picked.filter((x) => x.id !== p.id)), `p${p.id}`))}
          {manual.map((m, i) => row([code(m.account), '', m.name, amt(m.balance, 'dr'), amt(m.balance, 'cr')], '', () => setManual(manual.filter((_, j) => j !== i)), `m${i}`))}
          {Math.abs(need) > 0.005 && row(['', '', 'Open balance', amt(need, 'dr'), amt(need, 'cr')], 'text-[#adb5bd]')}
        </tbody>
      </table>
      <div className="mt-3 flex border-b border-line">
        {([['partner', 'Customer/Vendor Matching'], ['misc', 'Miscellaneous Matching'], ['manual', 'Manual Operations']] as const).map(([k, label]) => (
          <button key={k} className={`px-4 py-2 ${tab === k ? 'rounded-t border border-b-white border-line' : 'text-primary'}`} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>
      <div className="border border-t-0 border-line p-3">
        {tab === 'manual' ? (
          <div className="flex flex-wrap items-end gap-2">
            <div className="w-64"><Many2One relation="account.account" value={mAcc} onChange={setMAcc} placeholder="Account" /></div>
            <input className="inp w-64" placeholder="Label" value={mName} onChange={(e) => setMName(e.target.value)} aria-label="Label" />
            <input className="inp w-40 text-right" placeholder={String(Math.abs(need))} value={mAmt} onChange={(e) => setMAmt(e.target.value)} aria-label="Amount" />
            <button className="btn" disabled={!mAcc} onClick={() => { const v = Math.abs(Number(mAmt || Math.abs(need))) * (need < 0 ? -1 : 1); setManual([...manual, { account: mAcc, name: mName, balance: v }]); setMAmt(''); }}>Add</button>
          </div>
        ) : (
          <>
            <div className="mb-2 flex w-80"><input className="inp" placeholder="Filter on account, label, partner, amount,..." value={q} onChange={(e) => { setQ(e.target.value); setLimit(15); }} aria-label="Filter open items" /></div>
            <table className="w-full text-[14px]"><tbody>
              {cand.data?.rows.map((r) => row([code(r.account_id), us(r.date), `${r.move_id?.[1] ?? ''}: ${r.name ?? ''}`, amt(r.amount_residual, 'dr'), amt(r.amount_residual, 'cr')], '', () => setPicked([...picked, r]), r.id))}
            </tbody></table>
            {cand.data && cand.data.total > cand.data.rows.length && <button className={`mt-1 block w-full text-center ${linkCls}`} onClick={() => setLimit(limit + 15)}>Load more... ({cand.data.total - cand.data.rows.length} remaining)</button>}
            {cand.data && !cand.data.rows.length && <div className="py-2 text-muted">No open items{tab === 'partner' && !partner ? ' — choose a partner' : ''}.</div>}
          </>
        )}
      </div>
    </div>
  );
}
