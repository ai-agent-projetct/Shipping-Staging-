import { createElement, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qs } from './api.ts';
import { useMeta } from './App.tsx';
import { Many2One, Modal } from './fields.tsx';

type Rec = Record<string, any>;

/** Render stored message HTML with a small tag allow-list; everything else becomes text. */
const ALLOWED = new Set(['B', 'I', 'U', 'UL', 'LI', 'BR', 'P', 'STRONG', 'EM']);
export function SafeHtml({ html }: { html: string }) {
  const walk = (n: Node, key: number): ReactNode => {
    if (n.nodeType === Node.TEXT_NODE) return n.textContent;
    if (n.nodeType !== Node.ELEMENT_NODE) return null;
    const el = n as Element, kids = [...el.childNodes].map(walk);
    if (!ALLOWED.has(el.tagName)) return <span key={key}>{kids}</span>;
    return createElement(el.tagName.toLowerCase(), { key, className: el.tagName === 'UL' && el.classList.contains('o-tracking') ? 'o-tracking' : undefined }, el.tagName === 'BR' ? undefined : kids);
  };
  const body = new DOMParser().parseFromString(html ?? '', 'text/html').body;
  return <>{[...body.childNodes].map(walk)}</>;
}

export function relTime(d: string) {
  const s = (Date.now() - new Date(d).getTime()) / 1000;
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)} minute${s < 120 ? '' : 's'} ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} hour${s < 7200 ? '' : 's'} ago`;
  return new Date(d).toLocaleDateString();
}
const dayLabel = (d: string) => {
  const day = new Date(d).toDateString(), t = new Date();
  if (day === t.toDateString()) return 'Today';
  t.setDate(t.getDate() - 1);
  return day === t.toDateString() ? 'Yesterday' : new Date(d).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
};
export const Avatar = ({ name, size = 32 }: { name?: string; size?: number }) => {
  const hue = [...(name ?? 'S')].reduce((h, ch) => h + ch.charCodeAt(0), 0) % 360;
  return <span className="grid shrink-0 place-items-center rounded font-bold text-white" style={{ width: size, height: size, background: `hsl(${hue} 45% 55%)`, fontSize: size / 2.4 }}>{(name ?? 'S')[0]?.toUpperCase()}</span>;
};

/** Messages grouped by day, newest first, like the Odoo thread. */
export function MessageList({ msgs, onStar, extra }: { msgs: any[]; onStar?: (m: any) => void; extra?: (m: any) => ReactNode }) {
  let last = '';
  return (
    <ul className="space-y-1">
      {msgs.map((m) => {
        const day = dayLabel(m.create_date), sep = day !== last; last = day;
        return [
          sep && <li key={`d-${m.id}`} className="my-3 flex items-center gap-3 text-[12px] text-muted"><span className="h-px flex-1 bg-line" />{day}<span className="h-px flex-1 bg-line" /></li>,
          <li key={m.id} className={`o-msg group flex gap-3 rounded px-2 py-1.5 ${m.is_note ? 'bg-[#f8f9fa]' : ''}`}>
            <Avatar name={m.author ?? 'System'} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 text-[12px]">
                <b className="text-[#212529]">{m.author ?? 'System'}</b>
                <span className="text-muted" title={new Date(m.create_date).toLocaleString()}>- {relTime(m.create_date)}</span>
                {m.is_note && <span className="text-muted">· Note</span>}
                {extra?.(m)}
                {onStar && <button className={`ml-auto ${m.starred ? 'text-amber-500' : 'text-muted opacity-0 group-hover:opacity-100'}`} title={m.starred ? 'Unstar' : 'Mark as Todo'} onClick={() => onStar(m)}>★</button>}
              </div>
              <div className="whitespace-pre-wrap break-words"><SafeHtml html={m.body} /></div>
            </div>
          </li>,
        ];
      })}
      {!msgs.length && <li className="py-6 text-center text-muted">No messages yet.</li>}
    </ul>
  );
}

export async function starMessage(m: any) { await api('POST', '/inbox/mark', { ids: [m.id], starred: !m.starred }); }

export function Chatter({ model, id }: { model: string; id: number }) {
  const meta = useMeta();
  const qc = useQueryClient();
  const actsChanged = () => { acts.refetch(); qc.invalidateQueries({ queryKey: ['systray'] }); };
  const [mode, setMode] = useState<'message' | 'note' | null>(null);
  const [scheduling, setScheduling] = useState(false);
  const [body, setBody] = useState('');
  const [showFollowers, setShowFollowers] = useState(false);
  const msgs = useQuery({ queryKey: ['chatter', model, id], queryFn: () => api<any[]>('GET', `/m/${model}/${id}/messages`) });
  const followers = useQuery({ queryKey: ['followers', model, id], queryFn: () => api<any[]>('GET', `/m/${model}/${id}/followers`) });
  const acts = useQuery({ queryKey: ['activities', model, id], queryFn: () => api('GET', `/m/mail.activity?${qs({ domain: [['res_model', '=', model], ['res_id', '=', id], ['done', '=', false]], fields: 'summary,activity_type_id,date_deadline,user_id,note' })}`) });
  const atts = useQuery({ queryKey: ['attachments', model, id], queryFn: () => api('GET', `/m/ir.attachment?${qs({ domain: [['res_model', '=', model], ['res_id', '=', id]], fields: 'name,mimetype,file_size' })}`) });
  const following = !!followers.data?.some((f) => f.user_id === meta.user.id);
  const post = async () => {
    if (!body.trim()) return;
    await api('POST', `/m/${model}/${id}/messages`, { body, note: mode === 'note' });
    setBody(''); setMode(null); msgs.refetch(); followers.refetch();
  };
  const follow = async (on: boolean) => { await api('POST', `/m/${model}/${id}/follow`, { follow: on }); followers.refetch(); };
  const upload = (file: File) => {
    const r = new FileReader();
    r.onload = async () => { await api('POST', '/m/ir.attachment', { name: file.name, res_model: model, res_id: id, mimetype: file.type, file_size: file.size, datas: String(r.result).split(',')[1] }); atts.refetch(); };
    r.readAsDataURL(file);
  };
  const today = new Date().toLocaleDateString('sv');
  const tab = (m: 'message' | 'note', label: string) => (
    <button className={`rounded px-2 py-1 ${mode === m ? 'bg-primary text-white' : 'text-[#212529] hover:bg-[#e9ecef]'}`} onClick={() => setMode(mode === m ? null : m)}>{label}</button>
  );
  return (
    <div className="no-print mx-auto mb-8 w-full max-w-[1400px] px-1">
      <div className="flex flex-wrap items-center gap-1 border-b border-line pb-2">
        {tab('message', 'Send message')}
        {tab('note', 'Log note')}
        <button className="rounded px-2 py-1 hover:bg-[#e9ecef]" onClick={() => setScheduling(true)}>🕓 Schedule activity</button>
        <div className="ml-auto flex items-center gap-1">
          <label className="cursor-pointer rounded px-2 py-1 hover:bg-[#e9ecef]" title="Attach a file">📎 {atts.data?.total ?? 0}<input type="file" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} /></label>
          <button className={`group rounded px-2 py-1 ${following ? 'text-green-700 hover:text-red-700' : 'hover:bg-[#e9ecef]'}`} onClick={() => follow(!following)}>
            {following ? <><span className="group-hover:hidden">✓ Following</span><span className="hidden group-hover:inline">✕ Unfollow</span></> : 'Follow'}
          </button>
          <div className="relative">
            <button className="rounded px-2 py-1 hover:bg-[#e9ecef]" title="Show Followers" onClick={() => setShowFollowers(!showFollowers)}>👤 {followers.data?.length ?? 0}</button>
            {showFollowers && (
              <div className="absolute right-0 top-full z-30 mt-1 w-56 rounded border border-line bg-white py-1 shadow-lg" onMouseLeave={() => setShowFollowers(false)}>
                {followers.data?.map((f) => <div key={f.id} className="flex items-center gap-2 px-3 py-1"><Avatar name={f.name} size={20} />{f.name}</div>)}
                <div className="border-t border-line px-3 py-1">
                  <Many2One relation="res.users" value={null} placeholder="Add Followers" onChange={async (v) => { if (v) { await api('POST', `/m/${model}/${id}/follow`, { user_id: v[0] }); followers.refetch(); } }} />
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
      {mode && (
        <div className="mt-2 flex gap-3">
          <Avatar name={meta.user.name} />
          <div className="flex-1">
            {mode === 'message' && <div className="mb-1 text-[12px] text-muted">To: Followers of this document</div>}
            <textarea autoFocus className="w-full rounded border border-line p-2" rows={3} placeholder={mode === 'note' ? 'Log an internal note...' : 'Send a message to followers...'} value={body} onChange={(e) => setBody(e.target.value)} />
            <button className="btn btn-primary mt-1" onClick={post}>{mode === 'note' ? 'Log' : 'Send'}</button>
          </div>
        </div>
      )}
      {scheduling && <ScheduleActivity model={model} id={id} onClose={() => setScheduling(false)} onDone={() => { setScheduling(false); actsChanged(); }} />}
      {acts.data?.rows?.length ? (
        <div className="mt-3">
          <div className="my-2 flex items-center gap-3 text-[12px] text-muted"><span className="h-px flex-1 bg-line" />Planned activities<span className="h-px flex-1 bg-line" /></div>
          {acts.data.rows.map((a: any) => {
            const late = a.date_deadline < today, now = a.date_deadline === today;
            return (
              <div key={a.id} className="mb-1 flex items-center gap-2 px-2 py-1.5">
                <span className={`grid h-6 w-6 place-items-center rounded-full text-[11px] text-white ${late ? 'bg-red-600' : now ? 'bg-amber-500' : 'bg-green-600'}`}>🕓</span>
                <b className={late ? 'text-red-600' : now ? 'text-amber-600' : 'text-green-700'}>{late ? 'Overdue' : now ? 'Today' : `Due ${a.date_deadline}`}:</b>
                <b>{a.summary || a.activity_type_id?.[1] || 'To Do'}</b><span className="text-muted">for {a.user_id?.[1]}</span>
                <button className="ml-2 text-primary hover:underline" onClick={async () => { await api('POST', `/m/mail.activity/${a.id}/do/action_done`); actsChanged(); msgs.refetch(); }}>✓ Mark Done</button>
                <button className="text-muted hover:text-red-700" onClick={async () => { await api('DELETE', `/m/mail.activity/${a.id}`); actsChanged(); }}>✕ Cancel</button>
              </div>
            );
          })}
        </div>
      ) : null}
      {atts.data?.rows?.length ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {atts.data.rows.map((a: any) => (
            <span key={a.id} className="inline-flex items-center gap-2 rounded border border-line bg-white px-2 py-1">
              <button className="text-primary hover:underline" onClick={async () => { const f = await api('GET', `/m/ir.attachment/${a.id}`); const l = document.createElement('a'); l.href = `data:${f.mimetype || 'application/octet-stream'};base64,${f.datas}`; l.download = f.name; l.click(); }}>{a.name}</button>
              <button className="text-muted hover:text-red-700" title="Delete attachment" onClick={async () => { if (confirm(`Delete ${a.name}?`)) { await api('DELETE', `/m/ir.attachment/${a.id}`); atts.refetch(); } }}>×</button>
            </span>
          ))}
        </div>
      ) : null}
      <div className="mt-2"><MessageList msgs={msgs.data ?? []} onStar={async (m) => { await starMessage(m); msgs.refetch(); }} /></div>
    </div>
  );
}

function ScheduleActivity({ model, id, onClose, onDone }: { model: string; id: number; onClose: () => void; onDone: () => void }) {
  const meta = useMeta();
  const [a, setA] = useState<Rec>({ date_deadline: new Date().toLocaleDateString('sv'), user: [meta.user.id, meta.user.name] });
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    try {
      await api('POST', '/m/mail.activity', { res_model: model, res_id: id, activity_type_id: a.type?.[0] ?? null, summary: a.summary ?? null, note: a.note ?? null, date_deadline: a.date_deadline, user_id: a.user?.[0] ?? meta.user.id });
      onDone();
    } catch (e) { setErr((e as Error).message); }
  };
  return (
    <Modal title="Schedule Activity" onClose={onClose} footer={<><button className="btn btn-primary" onClick={save}>Schedule</button><button className="btn" onClick={onClose}>Discard</button></>}>
      {err && <div className="mb-2 rounded bg-red-50 p-2 text-red-800">{err}</div>}
      <div className="grid-form">
        <label>Activity Type</label><Many2One relation="mail.activity.type" value={a.type} onChange={(v) => setA({ ...a, type: v })} />
        <label>Summary</label><input className="inp" value={a.summary ?? ''} onChange={(e) => setA({ ...a, summary: e.target.value })} />
        <label>Due Date</label><input type="date" className="inp" value={a.date_deadline} onChange={(e) => setA({ ...a, date_deadline: e.target.value })} />
        <label>Assigned to</label><Many2One relation="res.users" value={a.user} onChange={(v) => setA({ ...a, user: v })} />
      </div>
      <textarea className="mt-2 w-full rounded border border-line p-2" rows={3} placeholder="Log a note..." value={a.note ?? ''} onChange={(e) => setA({ ...a, note: e.target.value })} />
    </Modal>
  );
}
