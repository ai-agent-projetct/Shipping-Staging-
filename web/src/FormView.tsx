import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qs, type Model, type Button, type Field, type Section } from './api.ts';
import { useMeta } from './App.tsx';
import { FieldGrid, FieldInput, Many2One, Many2Many, Modal } from './fields.tsx';
import { Chatter } from './chatter.tsx';
import { money, can, flagOf } from './api.ts';
import { evalDomain, resolveTokens } from './domain.ts';

type Rec = Record<string, any>;

function childPayload(models: Record<string, Model>, mo: Model, row: Rec, inverse?: string): Rec {
  const out: Rec = row.id ? { id: row.id } : {};
  for (const [k, f] of Object.entries(mo.fields)) {
    if (f.readonly || k === inverse || row[k] === undefined) continue;
    out[k] = f.type === 'o2m' ? (row[k] ?? []).map((r: Rec) => childPayload(models, models[f.relation!], r, f.inverse)) : row[k];
  }
  return out;
}
function payload(models: Record<string, Model>, mo: Model, rec: Rec, dirty: Set<string> | 'all'): Rec {
  const out: Rec = {};
  for (const [k, f] of Object.entries(mo.fields)) {
    if (f.readonly || rec[k] === undefined || (dirty !== 'all' && !dirty.has(k))) continue;
    out[k] = f.type === 'o2m' ? (rec[k] ?? []).map((r: Rec) => childPayload(models, models[f.relation!], r, f.inverse)) : rec[k];
  }
  return out;
}

function Dropdown({ label, children, right, plain }: { label: ReactNode; children: ReactNode; right?: boolean; plain?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h);
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button className={plain ? 'h-full' : 'btn'} onClick={() => setOpen(!open)} aria-expanded={open}>{label}{plain ? '' : ' ▾'}</button>
      {open && <div className={`absolute ${right ? 'right-0' : 'left-0'} top-full z-40 mt-1 min-w-52 rounded border border-line bg-white py-1 shadow-lg`} onClick={() => setOpen(false)}>{children}</div>}
    </div>
  );
}
const MenuBtn = ({ onClick, children, danger }: { onClick: () => void; children: ReactNode; danger?: boolean }) =>
  <button className={`block w-full px-3 py-1 text-left hover:bg-[#f1f3f5] ${danger ? 'text-red-700' : ''}`} onClick={onClick}>{children}</button>;

export default function FormView({ model, id, ctx, title, base }: { model: string; id: string; ctx?: Record<string, unknown>; title: string; base: string }) {
  const meta = useMeta();
  const mo = meta.models[model];
  const nav = useNavigate();
  const loc = useLocation();
  const qc = useQueryClient();
  const isNew = id === 'new';
  const ids: number[] = (loc.state as any)?.ids ?? [];
  const [rec, setRec] = useState<Rec | null>(null);
  const [editing, setEditing] = useState(isNew);
  const [dirty, setDirty] = useState<Set<string>>(new Set());
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<Button | null>(null);
  const [tab, setTab] = useState(0);
  const [chatterKey, setChatterKey] = useState(0);

  const load = async () => {
    setErr(null);
    try { setRec(isNew ? await api('GET', `/m/${model}/defaults?${qs({ ctx })}`) : await api('GET', `/m/${model}/${id}`)); setDirty(new Set()); }
    catch (e) { setErr((e as Error).message); }
  };
  useEffect(() => { load(); }, [model, id]);
  const smart = useQuery({ queryKey: ['smart', model, id, rec?.write_date], enabled: !isNew && !!mo?.smart?.length, queryFn: () => api<any[]>('GET', `/m/${model}/${id}/smart`) });

  if (!mo) return <div className="p-8">Unknown model {model}</div>;
  if (!rec) return <div className="p-8 text-muted">{err ?? 'Loading…'}</div>;

  const ro = !editing;
  const set = (k: string, v: any) => { setRec((r) => ({ ...r!, [k]: v })); setDirty((d) => new Set(d).add(k)); };
  const save = async (goTo = true): Promise<number | null> => {
    setBusy(true); setErr(null);
    try {
      const body = payload(meta.models, mo, rec, isNew ? 'all' : dirty);
      const r = isNew ? await api('POST', `/m/${model}`, body) : await api('PUT', `/m/${model}/${id}`, body);
      setRec(r); setDirty(new Set()); setEditing(false); qc.invalidateQueries({ queryKey: ['list', model] });
      if (isNew && goTo) nav(`${base}/${r.id}`, { replace: true });
      return r.id;
    } catch (e) { setErr((e as Error).message); return null; } finally { setBusy(false); }
  };
  const discard = () => { if (isNew) nav(-1); else { load(); setEditing(false); } };
  const openPrint = (name: string) => window.open(`/api/print/${model}/${rec.id}/${name}`, '_blank');
  const run = async (b: Button, params: Rec = {}) => {
    setDialog(null);
    // like Odoo, a header button on a new or edited record saves it first
    const wasNew = isNew; let rid = rec.id;
    if (isNew || dirty.size) { rid = await save(false); if (!rid) return; }
    if (b.print) { window.open(`/api/print/${model}/${rid}/${b.print}`, '_blank'); if (wasNew) nav(`${base}/${rid}`, { replace: true }); return; }
    setBusy(true); setErr(null);
    try {
      const r = await api('POST', `/m/${model}/${rid}/do/${b.name}`, params);
      if (wasNew) { nav(`${base}/${rid}`, { replace: true }); return; }
      setRec(r.record); setChatterKey((k) => k + 1); qc.invalidateQueries({ queryKey: ['list'] });
      const res = r.result ?? {};
      if (res.job_id) nav(`/m/nvocc.service.job/${res.job_id}`);
      else if (res.move_id) nav(`/m/account.move/${res.move_id}`);
      else if (res.repair_id) nav(`/m/maintenance.repair.request/${res.repair_id}`);
      else if (res.move_ids?.length) nav(`/m/account.move?${qs({ domain: [['id', 'in', res.move_ids]], title: 'Created Documents' })}`);
      else if (res.print) openPrint(res.print);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const click = (b: Button) => {
    if (b.confirm?.startsWith('yes:')) { if (confirm(b.confirm.slice(4))) run(b); return; }
    if (b.confirm) setDialog(b); else run(b);
  };
  const remove = async () => {
    if (!confirm('Delete this record? This cannot be undone.')) return;
    try { await api('DELETE', `/m/${model}/${rec.id}`); qc.invalidateQueries({ queryKey: ['list', model] }); nav(base); } catch (e) { setErr((e as Error).message); }
  };
  const duplicate = async () => {
    try { const r = await api('POST', `/m/${model}/${rec.id}/copy`); qc.invalidateQueries({ queryKey: ['list', model] }); nav(`${base}/${r.id}`); setEditing(true); } catch (e) { setErr((e as Error).message); }
  };
  const archive = async (active: boolean) => { try { setRec(await api('PUT', `/m/${model}/${rec.id}`, { active })); } catch (e) { setErr((e as Error).message); } };

  const stateField = mo.state;
  const stateVal = stateField ? rec[stateField] : undefined;
  const allStates = stateField ? mo.fields[stateField].options!.map(([k]) => k) : [];
  const steps = !stateField ? [] : Array.isArray(mo.statusbar) ? mo.statusbar : mo.statusbar ? mo.statusbar.values[rec[mo.statusbar.field]] ?? allStates : allStates;
  const shownSteps = stateVal && !steps.includes(stateVal) ? [...steps, stateVal] : steps;
  const visible = (b: Button) => (b.invisible ? !evalDomain(resolveTokens(b.invisible, meta.user.id), rec) : !b.states || b.states.includes(stateVal));
  const buttons = (mo.buttons ?? []).filter(visible);

  const titleField = mo.fields[mo.rec];
  const titleIsInput = editing && titleField && titleField.type === 'char' && !titleField.readonly;
  const titles = (mo.title ?? [mo.rec]).filter((n) => mo.fields[n]);
  const used = new Set<string>([...titles, ...(stateField ? [stateField] : []), ...[mo.titleTop, mo.titleSub, mo.titleImage].filter(Boolean) as string[]]);
  // sections and notebook pages can be hidden by a domain on the record (Odoo attrs invisible)
  const shownSec = (s: Section) => !s.invisible || !evalDomain(resolveTokens(s.invisible, meta.user.id), rec);
  const sections = (mo.form?.sections ?? [{ fields: Object.values(mo.fields).filter((f) => f.type !== 'o2m').map((f) => f.name) }]).filter(shownSec);
  const tabs: Section[] = (mo.form?.tabs ?? Object.values(mo.fields).filter((f) => f.type === 'o2m').map((f) => ({ title: f.label, fields: [f.name] }))).filter(shownSec);
  const clean = (names: string[]) => names.filter((n) => mo.fields[n] && !used.has(n));
  const pos = ids.indexOf(Number(id));
  const go = (d: number) => { const n = ids[(pos + d + ids.length) % ids.length]; nav(`${base}/${n}`, { state: { ids } }); };

  return (
    <div className="flex min-h-full flex-col bg-[#f9fafb]">
      <div className="no-print sticky top-0 z-20 border-b border-line bg-white px-4 py-2">
        <div className="text-[18px] text-[#495057]"><Link to={base} className="text-primary hover:underline">{title}</Link> / {isNew ? 'New' : rec.display_name || `#${rec.id}`}</div>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          {editing ? <>
            <button className="btn btn-primary" disabled={busy} onClick={() => save()}>Save</button>
            <button className="btn" disabled={busy} onClick={discard}>Discard</button>
          </> : <>
            {can(meta, model, 'w') && <button className="btn btn-primary" onClick={() => setEditing(true)}>Edit</button>}
            {can(meta, model, 'c') && <button className="btn" onClick={() => nav(`${base}/new${ctx ? `?ctx=${encodeURIComponent(JSON.stringify(ctx))}` : ''}`)}>Create</button>}
          </>}
          {!isNew && (
            <div className="mx-auto flex gap-2">
              {mo.prints?.length ? <Dropdown label="🖶 Print">{mo.prints.map((p) => <MenuBtn key={p.name} onClick={() => openPrint(p.name)}>{p.label}</MenuBtn>)}</Dropdown> : null}
              {(can(meta, model, 'w') || can(meta, model, 'c') || can(meta, model, 'd')) && <Dropdown label="⚙ Action">
                {mo.fields.active && can(meta, model, 'w') && (rec.active === false ? <MenuBtn onClick={() => archive(true)}>Unarchive</MenuBtn> : <MenuBtn onClick={() => archive(false)}>Archive</MenuBtn>)}
                {can(meta, model, 'c') && <MenuBtn onClick={duplicate}>Duplicate</MenuBtn>}
                {can(meta, model, 'd') && <MenuBtn danger onClick={remove}>Delete</MenuBtn>}
                {(mo.actionMenu ?? []).filter(visible).map((b) => <MenuBtn key={b.name} onClick={() => click(b)}>{b.label}</MenuBtn>)}
              </Dropdown>}
            </div>
          )}
          {pos >= 0 && ids.length > 1 && (
            <div className="ml-auto flex items-center gap-1 text-muted">{pos + 1} / {ids.length}
              <button className="btn px-2" onClick={() => go(-1)} aria-label="Previous record">‹</button><button className="btn px-2" onClick={() => go(1)} aria-label="Next record">›</button>
            </div>
          )}
        </div>
      </div>
      {err && <div className="mx-4 mt-3 rounded border border-red-200 bg-red-50 p-3 text-red-800" role="alert">{err}</div>}
      {rec.active === false && <div className="mx-4 mt-3 rounded bg-[#fff3cd] p-2 text-[#664d03]">This record is archived.</div>}
      {model === 'account.move' && rec.state === 'draft' && meta.company.lock_date && rec.date && rec.date <= meta.company.lock_date && (
        <div className="border-b border-[#ffe69c] bg-[#fff3cd] px-4 py-2 text-[#664d03]" role="alert">
          The accounting date being set prior to the user lock date {usDate(meta.company.lock_date)}, it will be changed to {usDate(new Date().toLocaleDateString('sv'))} upon posting.
        </div>
      )}
      {(buttons.length || shownSteps.length) ? (
        <div className="no-print flex flex-wrap items-center gap-2 border-b border-line bg-white px-4 py-2">
          {buttons.map((b, i) => <button key={`${b.name}-${i}`} disabled={busy} className={`btn ${b.primary ? 'btn-primary' : ''}`} onClick={() => click(b)}>{b.label}</button>)}
          <div className="ml-auto flex">{shownSteps.map((s) => <span key={s} className={`status-step ${s === stateVal ? 'on' : ''}`}>{mo.fields[stateField!].options!.find(([k]) => k === s)?.[1] ?? s}</span>)}</div>
        </div>
      ) : null}
      <div className="mx-auto my-4 w-full max-w-[1400px] rounded border border-line bg-white shadow-sm">
        {!isNew && smart.data?.length ? (
          <div className="flex flex-wrap justify-end border-b border-line">
            {smart.data.slice(0, 7).map((s) => <SmartBtn key={s.label} s={s} id={rec.id} />)}
            {smart.data.length > 7 && (
              <div className="border-l border-line"><Dropdown plain right label={<span className="flex h-full min-w-24 items-center justify-center gap-1 px-3 py-2 text-primary hover:bg-[#f8f9fa]">More ▾</span>}>
                {smart.data.slice(7).map((s) => <SmartBtn key={s.label} s={s} id={rec.id} row />)}
              </Dropdown></div>
            )}
          </div>
        ) : null}
        <div className="p-5">
          {titleField && (
            <div className="mb-4 flex items-start gap-6">
              <div className="min-w-0 flex-1">
                {mo.titleTop && mo.fields[mo.titleTop] && !(mo.fields[mo.titleTop].invisible && evalDomain(resolveTokens(mo.fields[mo.titleTop].invisible!, meta.user.id), rec)) && (mo.titleTopLabel
                  ? <div className="mb-1 text-[14px] font-semibold">{mo.fields[mo.titleTop].options?.find(([k]) => k === rec[mo.titleTop!])?.[1] ?? ''}</div>
                  : <div className="mb-1"><FieldInput field={mo.fields[mo.titleTop]} value={rec[mo.titleTop]} onChange={(v) => set(mo.titleTop!, v)} readonly={ro} rec={rec} /></div>)}
                <div className="flex flex-wrap items-end gap-x-10 gap-y-2">
                  {titles.map((n, i) => {
                    const f = mo.fields[n];
                    const editable = editing && !f.readonly && ['char', 'm2o'].includes(f.type);
                    const big = i === 0 ? 'text-[26px]' : 'text-[20px]';
                    return (
                      <div key={n} className={i === 0 ? 'min-w-64 flex-1' : 'min-w-40'}>
                        {!mo.titleTop && <div className="text-[12px] font-semibold text-muted">{f.label}</div>}
                        {editable
                          ? (f.type === 'm2o' ? <FieldInput field={f} value={rec[n]} onChange={(v) => set(n, v)} /> : <input className={`inp ${big} font-semibold ${f.required ? 'inp-req' : ''}`} placeholder={f.placeholder} value={rec[n] ?? ''} onChange={(e) => set(n, e.target.value)} />)
                          : <div className={`${big} font-semibold`}>{f.type === 'm2o' ? rec[n]?.[1] : rec[n] && rec[n] !== '/' ? rec[n] : i === 0 ? (mo.titleDraft && rec[mo.state ?? 'state'] === 'draft' ? mo.titleDraft : 'New') : ''}</div>}
                      </div>
                    );
                  })}
                </div>
                {mo.titleSub && rec[mo.titleSub] && <div className="mt-3">{rec[mo.titleSub]}</div>}
              </div>
              {mo.badge && rec[mo.badge] && <span className="shrink-0 rounded bg-[#17a2b8] px-2 py-0.5 text-[15px] font-semibold text-white">{mo.fields[mo.badge].options?.find(([k]) => k === rec[mo.badge!])?.[1] ?? rec[mo.badge]}</span>}
              {mo.flag && rec[mo.flag] && <span className="shrink-0 rounded border border-line px-2 text-[56px] leading-[1.15]" title={rec[mo.flag]} aria-label={`Flag ${rec[mo.flag]}`}>{flagOf(rec[mo.flag])}</span>}
              {mo.titleImage && mo.fields[mo.titleImage] && <div className="shrink-0"><FieldInput field={{ ...mo.fields[mo.titleImage], widget: 'image' }} value={rec[mo.titleImage]} onChange={(v) => set(mo.titleImage!, v)} readonly={ro} /></div>}
            </div>
          )}
          {sections.reduce<Section[][]>((rows, sec, i) => { if (sec.half && sections[i - 1]?.half && rows[rows.length - 1].length < 2) rows[rows.length - 1].push(sec); else rows.push([sec]); return rows; }, []).map((row, ri) => (
            <div key={ri} className={row[0].half ? 'grid grid-cols-1 gap-x-8 lg:grid-cols-2' : ''}>{row.map((s, i) => {
            const names = clean(s.fields);
            const btns = !isNew ? (s.buttons ?? []).filter(visible) : [];
            return names.length ? (
              <section key={i} className="mb-5">
                {(s.title || btns.length > 0) && (
                  <div className="mb-2 flex flex-wrap items-center gap-2 border-b border-line pb-1">
                    {s.title && <h3 className="text-[16px] font-semibold text-section">{s.title}</h3>}
                    <div className="ml-auto flex flex-wrap gap-1">{btns.map((b) => <button key={b.name} disabled={busy} className={`btn py-0.5 ${b.primary ? 'btn-primary' : ''}`} title={b.print ? 'Download template' : undefined} onClick={() => click(b)}>{b.label}</button>)}</div>
                  </div>
                )}
                <FieldGrid model={model} names={names} rec={rec} set={set} two={!s.cols && names.length > 4} three={s.cols === 3} ro={ro} />
              </section>
            ) : null;
          })}</div>))}
          {tabs.length > 0 && (
            <div className="mt-4">
              <div className="flex flex-wrap border-b border-line" role="tablist">
                {tabs.map((t, i) => <button key={t.title} role="tab" aria-selected={tab === i} className={`-mb-px border px-3 py-1.5 ${tab === i ? 'border-line border-b-white bg-white font-semibold' : 'border-transparent text-primary'}`} onClick={() => setTab(i)}>{t.title}</button>)}
              </div>
              <div className="pt-3">
                {(() => {
                  const t = tabs[Math.min(tab, tabs.length - 1)];
                  const names = clean(t.fields);
                  const wide = names.filter((n) => mo.fields[n].type === 'html');
                  const rest = names.filter((n) => !wide.includes(n));
                  const btns = !isNew ? (t.buttons ?? []).filter(visible) : [];
                  return <>
                    {btns.length > 0 && <div className="mb-2 flex flex-wrap justify-end gap-1">{btns.map((b) => <button key={b.name} disabled={busy} className={`btn py-0.5 ${b.primary ? 'btn-primary' : ''}`} onClick={() => click(b)}>{b.label}</button>)}</div>}
                    {rest.length > 0 && <div className="mb-3"><FieldGrid model={model} names={rest} rec={rec} set={set} two={!t.cols && rest.length > 4} three={t.cols === 3} ro={ro} /></div>}
                    {wide.map((n) => <div key={n} className="mb-3"><FieldInput field={mo.fields[n]} value={rec[n]} onChange={(v) => set(n, v)} readonly={ro} /></div>)}
                  </>;
                })()}
              </div>
            </div>
          )}
          {!isNew && mo.footer === 'job_summary' && <JobSummary id={rec.id} stamp={rec.write_date} rec={rec} />}
        </div>
      </div>
      {!isNew && mo.chatter !== false && <Chatter key={chatterKey} model={model} id={rec.id} />}
      {dialog && <ActionDialog b={dialog} mo={mo} rec={rec} onClose={() => setDialog(null)} onRun={(p) => run(dialog, p)} />}
    </div>
  );
}

function ActionDialog({ b, mo, rec, onClose, onRun }: { b: Button; mo: Model; rec: Rec; onClose: () => void; onRun: (p: Rec) => void }) {
  const meta = useMeta();
  const [p, setP] = useState<Rec>(() => b.confirm === 'payment' ? { amount: rec.amount_residual, date: new Date().toLocaleDateString('sv'), ref: rec.name } : {});
  const upd = (k: string, v: any) => setP((x) => ({ ...x, [k]: v }));
  const [kind, relModel, param] = (b.confirm ?? '').split(':');
  const idsOf = (v: any) => (Array.isArray(v) ? v.map((x: any) => (Array.isArray(x) ? x[0] : x)) : []);
  let body: ReactNode = null, submit = () => onRun(p);
  const row = (label: string, el: ReactNode) => <><label>{label}</label><div>{el}</div></>;
  if (kind === 'state') {
    const f: Field = mo.fields[mo.state!];
    const steps = Array.isArray(mo.statusbar) ? mo.statusbar : mo.statusbar ? mo.statusbar.values[rec[mo.statusbar.field]] : undefined;
    const opts = f.options!.filter(([k]) => k !== rec[mo.state!] && (!steps || steps.includes(k) || ['cancel', 'cancelled', 'expire'].includes(k)));
    body = <div className="grid-form">{row('New status', <select className="inp" value={p.state ?? ''} onChange={(e) => upd('state', e.target.value)}><option value="" />{opts.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>)}
      {mo.fields.change_reason_id && row('Reason', <Many2One relation="change.reason" value={p.reasonRec} onChange={(v) => setP((x) => ({ ...x, reasonRec: v, reason_id: v?.[0], reason: v?.[1] }))} />)}
      {row('Remarks', <textarea className="w-full rounded border border-line p-2" rows={3} value={p.remarks ?? ''} onChange={(e) => setP((x) => ({ ...x, remarks: e.target.value, reason: [x.reasonRec?.[1], e.target.value].filter(Boolean).join(' — ') }))} />)}</div>;
  } else if (kind === 'text') {
    body = <textarea autoFocus className="w-full rounded border border-line p-2" rows={4} placeholder={relModel || 'Text'} value={p.text ?? ''} onChange={(e) => upd('text', e.target.value)} />;
  } else if (kind === 'reason') {
    body = <textarea className="w-full rounded border border-line p-2" rows={4} placeholder="Reason" value={p.reason ?? ''} onChange={(e) => upd('reason', e.target.value)} />;
  } else if (kind === 'payment') {
    body = <div className="grid-form">
      {row('Amount', <input type="number" step="any" className="inp" value={p.amount ?? ''} onChange={(e) => upd('amount', Number(e.target.value))} />)}
      {row('Journal', <Many2One relation="account.journal" domain={[['type', 'in', ['bank', 'cash']]]} value={p.journal} onChange={(v) => setP((x) => ({ ...x, journal: v, journal_id: v?.[0] }))} />)}
      {row('Payment Date', <input type="date" className="inp" value={p.date ?? ''} onChange={(e) => upd('date', e.target.value)} />)}
      {row('Memo', <input className="inp" value={p.ref ?? ''} onChange={(e) => upd('ref', e.target.value)} />)}
      {row('Cheque No', <input className="inp" value={p.cheque_no ?? ''} onChange={(e) => upd('cheque_no', e.target.value)} />)}
      {row('Ex. Rate', <input type="number" step="any" className="inp" placeholder={String(rec.currency_exchange_rate ?? 1)} value={p.currency_rate ?? ''} onChange={(e) => upd('currency_rate', Number(e.target.value))} />)}
      {row('Withholding Tax', <Many2One relation="account.tax" domain={[['tax_on_payment', '=', true]]} value={p.wht} onChange={(v) => setP((x) => ({ ...x, wht: v, withholding_tax_id: v?.[0] }))} />)}
    </div>;
  } else if (kind === 'pick') {
    body = <Many2Many relation={relModel} value={p.sel ?? []} onChange={(v) => upd('sel', v)} />;
    submit = () => onRun({ [param]: idsOf(p.sel) });
  } else if (kind === 'pick1' && relModel !== 'account.journal' && !mo.fields.partner_id) {
    body = <div className="grid-form">{row(meta.models[relModel]?.label ?? 'Record', <Many2One relation={relModel} value={p.sel} onChange={(v) => upd('sel', v)} />)}</div>;
    submit = () => onRun({ [param]: p.sel?.[0] });
  } else if (kind === 'pick1') {
    const dom = relModel === 'account.journal' ? [['type', 'in', ['bank', 'cash']]] : rec.partner_id ? [['partner_id', '=', rec.partner_id[0]], ['state', '=', 'posted']] : [];
    body = <div className="grid-form">{row(relModel === 'account.journal' ? 'Bank Journal' : 'Record', <Many2One relation={relModel} value={p.sel} domain={dom as any} onChange={(v) => upd('sel', v)} />)}
      {relModel !== 'account.journal' && row('Amount (optional)', <input type="number" step="any" className="inp" value={p.amount ?? ''} onChange={(e) => upd('amount', Number(e.target.value))} />)}</div>;
    submit = () => onRun({ [param]: p.sel?.[0], amount: p.amount });
  } else if (kind === 'csv' && relModel === 'containers') {
    body = <div className="space-y-2">
      <p className="text-muted">CSV columns as in the template: container_number, container_type, seal_number, commodity, pack_type, packages, gross_weight, volume, temperature, ventilation, goods_description.</p>
      <a className="text-primary hover:underline" href={`/api/print/${mo.name}/${rec.id}/__container_template`}>⭳ Download template</a>
      <input type="file" accept=".csv,text/csv" aria-label="Container file" onChange={(e) => { const f = e.target.files?.[0]; f && f.text().then((t) => upd('csv', t)); }} />
      <textarea className="h-40 w-full rounded border border-line p-2 font-mono text-[12px]" value={p.csv ?? ''} onChange={(e) => upd('csv', e.target.value)} />
    </div>;
    submit = () => onRun({ csv: p.csv });
  } else if (kind === 'csv') {
    body = <div className="space-y-2">
      <p className="text-muted">Columns: date, label, amount, partner, ref (or choose a sheet mapping).</p>
      <input type="file" accept=".csv,text/csv" onChange={(e) => { const f = e.target.files?.[0]; f && f.text().then((t) => upd('csv', t)); }} />
      <textarea className="h-40 w-full rounded border border-line p-2 font-mono text-[12px]" value={p.csv ?? ''} onChange={(e) => upd('csv', e.target.value)} />
      <div className="grid-form">{row('Sheet Mapping', <Many2One relation="account.statement.import.sheet.mapping" value={p.map} onChange={(v) => setP((x) => ({ ...x, map: v, mapping_id: v?.[0] }))} />)}</div>
    </div>;
    submit = () => onRun({ csv: p.csv, mapping_id: p.mapping_id });
  }
  return <Modal title={b.label} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={submit}>Confirm</button></>}>{body}</Modal>;
}

const SMART_ICON: Record<string, string> = { calendar: '📅', invoice: '📝', money: '💵', globe: '🌐' };
function SmartBtn({ s, id, row }: { s: any; id: number; row?: boolean }) {
  return (
    <Link className={`flex items-center gap-2 px-3 py-2 hover:bg-[#f8f9fa] ${row ? 'min-w-48' : 'min-w-32 border-l border-line'}`}
      to={`/m/${s.model}?${qs({ domain: [[s.field, '=', id], ...(s.domain ?? [])], title: s.label, ctx: { [s.field]: s.field.endsWith('_ids') ? [id] : id } })}`}>
      <span className="text-[20px] text-primary">{SMART_ICON[s.icon] ?? '▤'}</span><span className="leading-tight"><b className="block text-primary">{s.money ? money(s.count) : s.sum ? Number(s.count).toFixed(2) : s.count}</b><span className="text-[12px] text-muted">{s.label}</span></span>
    </Link>
  );
}

/** Job Summary card: receivable (green) / payable (red) x expected / invoiced / due. */
function JobSummary({ id, stamp, rec }: { id: number; stamp?: string; rec: Rec }) {
  const q = useQuery({ queryKey: ['job-summary', id, stamp], queryFn: () => api<any>('GET', `/m/nvocc.service.job/${id}/summary`) });
  if (!q.data) return null;
  const row = (label: string, d: any, tone: string) => (
    <tr><th className={`text-left ${tone}`}>{label}</th>{['expected', 'invoiced', 'due'].map((k) => <td key={k} className={`text-right tabular-nums ${tone}`}>{money(d[k])}</td>)}</tr>
  );
  return (
    <div className="mt-6 ml-auto w-full max-w-xl rounded border border-line">
      <div className="border-b border-line bg-[#f8f9fa] px-3 py-1.5 font-semibold">Job Summary</div>
      <table className="list"><thead><tr><th /><th className="text-right">Expected</th><th className="text-right">Invoiced</th><th className="text-right">Due</th></tr></thead>
        <tbody>{row('Receivable', q.data.receivable, 'text-green-700')}{row('Payable', q.data.payable, 'text-red-600')}</tbody></table>
      <table className="list border-t border-line"><thead><tr><th /><th className="text-right">Received</th><th className="text-right">Adjusted</th><th className="text-right">Refunded</th><th className="text-right">Balance</th></tr></thead>
        <tbody>
          <tr><th className="text-left">Security Deposit</th>{['deposit_received', 'deposit_adjusted_amount', 'deposit_refunded_amount', 'deposit_amount'].map((k) => <td key={k} className="text-right tabular-nums">{money(rec[k] ?? 0)}</td>)}</tr>
          <tr><th className="text-left">Detention</th>{['total_detention_received', 'detention_adjusted', 'detention_refunded', 'detention_balance'].map((k) => <td key={k} className="text-right tabular-nums">{money(rec[k] ?? 0)}</td>)}</tr>
        </tbody></table>
    </div>
  );
}

const usDate = (d: string) => { const [y, m, dd] = d.split('-'); return `${m}/${dd}/${y}`; };
