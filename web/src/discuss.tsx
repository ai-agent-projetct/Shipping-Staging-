import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qs } from './api.ts';
import { useMeta } from './App.tsx';
import { Many2One } from './fields.tsx';
import { Avatar, MessageList, starMessage } from './chatter.tsx';

type Box = { kind: 'box'; box: 'inbox' | 'starred' | 'history' } | { kind: 'channel'; id: number; name: string; chat?: boolean };

/** Odoo-style Discuss: mailboxes (Inbox / Starred / History), channels and direct messages. */
export function Discuss() {
  const meta = useMeta();
  const qc = useQueryClient();
  const [cur, setCur] = useState<Box>({ kind: 'box', box: 'inbox' });
  const [adding, setAdding] = useState<'channel' | 'chat' | null>(null);
  const [newName, setNewName] = useState('');
  const [body, setBody] = useState('');
  const tray = useQuery({ queryKey: ['systray'], queryFn: () => api<any>('GET', '/systray') });
  const channels = useQuery({ queryKey: ['channels'], queryFn: () => api('GET', `/m/discuss.channel?${qs({ fields: 'name,channel_type,member_ids', limit: 200, order: 'name' })}`) });
  const rows: any[] = channels.data?.rows ?? [];
  const chats = rows.filter((c) => c.channel_type === 'chat' && (c.member_ids ?? []).some((m: any) => m[0] === meta.user.id));
  const chans = rows.filter((c) => c.channel_type !== 'chat');
  const msgs = useQuery({
    queryKey: ['discuss', cur], refetchInterval: 30000,
    queryFn: () => cur.kind === 'box' ? api<any[]>('GET', `/inbox?${qs({ box: cur.box })}`) : api<any[]>('GET', `/m/discuss.channel/${cur.id}/messages`),
  });
  // channels read oldest → newest (composer at the bottom); mailboxes stay newest first, like Odoo
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => { if (cur.kind === 'channel' && scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight; }, [msgs.data, cur]);
  const refresh = () => { msgs.refetch(); tray.refetch(); qc.invalidateQueries({ queryKey: ['systray'] }); };
  const markAll = async () => { await api('POST', '/inbox/mark', {}); refresh(); };
  const unstarAll = async () => { await api('POST', '/inbox/mark', { starred: false }); refresh(); };
  const send = async () => {
    if (cur.kind !== 'channel' || !body.trim()) return;
    await api('POST', `/m/discuss.channel/${cur.id}/messages`, { body }); setBody(''); refresh();
  };
  const createChannel = async () => {
    if (!newName.trim()) return;
    const c = await api('POST', '/m/discuss.channel', { name: newName.trim(), channel_type: 'channel', member_ids: [meta.user.id] });
    setNewName(''); setAdding(null); await channels.refetch(); setCur({ kind: 'channel', id: c.id, name: c.name });
  };
  const openChat = async (user: [number, string]) => {
    setAdding(null);
    const ex = chats.find((c) => (c.member_ids ?? []).some((m: any) => m[0] === user[0]));
    const c = ex ?? await api('POST', '/m/discuss.channel', { name: user[1], channel_type: 'chat', member_ids: [meta.user.id, user[0]] });
    await channels.refetch(); setCur({ kind: 'channel', id: c.id, name: c.name, chat: true });
  };
  const item = (active: boolean, label: ReactNode, onClick: () => void, count?: number, key?: string | number) => (
    <button key={key} className={`flex w-full items-center gap-2 px-4 py-1.5 text-left ${active ? 'bg-[#e2e6ea] font-semibold' : 'hover:bg-[#e9ecef]'}`} onClick={onClick}>
      <span className="min-w-0 flex-1 truncate">{label}</span>{count ? <span className="rounded-full bg-primary px-1.5 text-[11px] text-white">{count}</span> : null}
    </button>
  );
  const isBox = (b: string) => cur.kind === 'box' && cur.box === b;
  const title = cur.kind === 'box' ? { inbox: 'Inbox', starred: 'Starred', history: 'History' }[cur.box] : `${cur.chat ? '' : '#'}${cur.name}`;
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-line px-4 py-2">
        <div className="mr-auto text-[18px] text-[#495057]">Discuss</div>
        {isBox('inbox') && <button className="btn" onClick={markAll} disabled={!msgs.data?.length}>Mark all read</button>}
        {isBox('starred') && <button className="btn" onClick={unstarAll} disabled={!msgs.data?.length}>Unstar all</button>}
      </div>
      <div className="flex min-h-0 flex-1">
        <aside className="w-56 shrink-0 overflow-y-auto border-r border-line bg-pane py-2">
          <button className="btn mx-4 mb-2 w-[calc(100%-2rem)] justify-center" disabled title="Video meetings are not available in this build">Start a meeting</button>
          {item(isBox('inbox'), '📥 Inbox', () => setCur({ kind: 'box', box: 'inbox' }), tray.data?.inbox)}
          {item(isBox('starred'), '★ Starred', () => setCur({ kind: 'box', box: 'starred' }), tray.data?.starred)}
          {item(isBox('history'), '🕘 History', () => setCur({ kind: 'box', box: 'history' }))}
          <div className="mt-4 flex items-center px-4 text-[11px] font-bold uppercase tracking-wide text-muted">Channels
            <button className="ml-auto text-[16px] leading-none text-muted hover:text-primary" title="Add or join a channel" onClick={() => setAdding(adding === 'channel' ? null : 'channel')}>+</button></div>
          {adding === 'channel' && <div className="px-4 py-1"><input autoFocus className="inp" placeholder="Channel name" value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && createChannel()} /></div>}
          {chans.map((c) => item(cur.kind === 'channel' && cur.id === c.id, `# ${c.name}`, () => setCur({ kind: 'channel', id: c.id, name: c.name }), undefined, c.id))}
          <div className="mt-4 flex items-center px-4 text-[11px] font-bold uppercase tracking-wide text-muted">Direct Messages
            <button className="ml-auto text-[16px] leading-none text-muted hover:text-primary" title="Start a conversation" onClick={() => setAdding(adding === 'chat' ? null : 'chat')}>+</button></div>
          {adding === 'chat' && <div className="px-4 py-1"><Many2One relation="res.users" value={null} domain={[['id', '!=', meta.user.id]]} placeholder="Find a user" onChange={(v) => v && openChat(v)} /></div>}
          {chats.map((c) => {
            const other = (c.member_ids ?? []).find((m: any) => m[0] !== meta.user.id);
            return item(cur.kind === 'channel' && cur.id === c.id, <span className="flex items-center gap-2"><Avatar name={other?.[1] ?? c.name} size={18} />{other?.[1] ?? c.name}</span>,
              () => setCur({ kind: 'channel', id: c.id, name: other?.[1] ?? c.name, chat: true }), undefined, c.id);
          })}
        </aside>
        <section className="flex min-w-0 flex-1 flex-col">
          <div className="border-b border-line px-4 py-2 font-semibold">{title}</div>
          <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto px-4 py-2">
            {cur.kind === 'box' && !msgs.data?.length && !msgs.isFetching
              ? <div className="grid h-full place-items-center text-center text-muted"><div><div className="text-[40px]">✉</div>
                {cur.box === 'inbox' ? <><b>Congratulations, your inbox is empty</b><div>New messages appear here.</div></> : cur.box === 'starred' ? <><b>No starred messages</b><div>Star messages to keep them here as todo.</div></> : <b>No history messages</b>}</div></div>
              : <MessageList msgs={cur.kind === 'channel' ? [...(msgs.data ?? [])].reverse() : msgs.data ?? []}
                  onStar={async (m) => { await starMessage(m); refresh(); }}
                  extra={(m) => <>{m.res_model && m.res_model !== 'discuss.channel' && <span className="text-muted">on <Link className="text-primary hover:underline" to={`/m/${m.res_model}/${m.res_id}`}>{m.record_name || `${m.model_label} #${m.res_id}`}</Link></span>}
                    {isBox('inbox') && <button className="text-muted hover:text-primary" title="Mark as Read" onClick={async () => { await api('POST', '/inbox/mark', { ids: [m.id] }); refresh(); }}>✓</button>}</>} />}
          </div>
          {cur.kind === 'channel' && (
            <div className="flex gap-2 border-t border-line p-3">
              <Avatar name={meta.user.name} />
              <textarea className="flex-1 rounded border border-line p-2" rows={2} placeholder={`Message ${title}...`} value={body} onChange={(e) => setBody(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} />
              <button className="btn btn-primary self-end" onClick={send}>Send</button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
