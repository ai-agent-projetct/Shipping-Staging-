import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Routes, Route, Navigate, useParams, useNavigate, useLocation, Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qs, indexMenu, findMenu, firstLeaf, setCurrencies, type Meta, type MenuItem } from './api.ts';
import ListView from './ListView.tsx';
import FormView from './FormView.tsx';
import { Login, ReportPage, Reconcile, JsonSpecImport } from './pages.tsx';
import { Discuss } from './discuss.tsx';
import { CalendarPage } from './calendar.tsx';
import { Avatar } from './chatter.tsx';
import { SettingsPage } from './settings.tsx';
import { JournalDashboard, BankRec } from './journal-dashboard.tsx';

const MetaCtx = createContext<Meta | null>(null);
export const useMeta = () => useContext(MetaCtx)!;

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/*" element={<Authed />} />
    </Routes>
  );
}

function Authed() {
  const q = useQuery({ queryKey: ['meta'], queryFn: () => api<Meta>('GET', '/meta') });
  const meta = useMemo(() => { if (!q.data) return null; setCurrencies(q.data); return { ...q.data, menu: indexMenu(q.data.menu) }; }, [q.data]);
  if (q.error) return <div className="p-8 text-red-700">{String((q.error as Error).message)}</div>;
  if (!meta) return <div className="p-8 text-muted">Loading…</div>;
  return (
    <MetaCtx.Provider value={meta}>
      <Shell>
        <Routes>
          <Route index element={<Navigate to={`/action/${firstLeaf(meta.menu[0]).id}`} replace />} />
          <Route path="action/:menuId" element={<Action />} />
          <Route path="action/:menuId/:id" element={<ActionRecord />} />
          <Route path="action/:menuId/m/:model" element={<Action />} />
          <Route path="action/:menuId/m/:model/:id" element={<ActionSubRecord />} />
          <Route path="action/:menuId/bankrec/:journal" element={<BankRec />} />
          <Route path="m/:model" element={<GenericList />} />
          <Route path="m/:model/:id" element={<GenericForm />} />
          <Route path="*" element={<div className="p-8">Not found</div>} />
        </Routes>
      </Shell>
    </MetaCtx.Provider>
  );
}

const ICONS: Record<string, string> = {
  chat: 'M4 5h16v10H8l-4 4z', book: 'M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11', ship: 'M3 17l2 3h14l2-3H3zm3-3V8h12v6M9 8V5h6v3',
  wrench: 'M14 6a4 4 0 0 0 5 5l-9 9-3-3 9-9a4 4 0 0 0-2-2z', tool: 'M4 20l7-7m2-2 7-7M14 4l6 6', calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  contacts: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-7 9a7 7 0 0 1 14 0', money: 'M3 6h18v12H3zM12 9v6M9 12h6', settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM4 12h2m12 0h2M12 4v2m0 12v2',
  gear: 'M12 8v8m-4-4h8M5 5l14 14M19 5 5 19', apps: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z', clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
};
const Icon = ({ name }: { name?: string }) => (
  <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={ICONS[name ?? ''] ?? 'M5 5h14v14H5z'} /></svg>
);

function Shell({ children }: { children: ReactNode }) {
  const meta = useMeta();
  const loc = useLocation();
  const nav = useNavigate();
  const qc = useQueryClient();
  const [lastApp, setLastApp] = useState('0');
  const m = loc.pathname.match(/^\/action\/([\d-]+)/);
  // /m/<model> links: keep the current app if it has that model, else the first app that does
  const mm = loc.pathname.match(/^\/m\/([^/]+)/);
  const hasModel = (it: MenuItem, model: string): boolean => it.model === model || !!it.children?.some((c) => hasModel(c, model));
  const cur = meta.menu.find((a) => a.id === lastApp);
  const appId = m ? m[1].split('-')[0] : (mm && !(cur && hasModel(cur, mm[1])) ? meta.menu.find((a) => hasModel(a, mm[1]))?.id : undefined) ?? lastApp;
  if (m && appId !== lastApp) setLastApp(appId);
  const app = meta.menu.find((x) => x.id === appId) ?? meta.menu[0];
  const [open, setOpen] = useState<string | null>(null);
  const logout = async () => { await api('POST', '/logout'); qc.clear(); nav('/login'); };
  return (
    <div className="flex h-full">
      <aside className="no-print w-52 shrink-0 bg-pane border-r border-line flex flex-col">
        <div className="flex items-center gap-2 px-3 py-3">
          <span className="grid h-7 w-7 place-items-center rounded-full bg-red-600 text-white font-bold">{meta.user.name[0]}</span>
          <div className="leading-tight"><div className="font-semibold">{meta.user.name}</div><div className="text-[11px] text-muted">{meta.company.name}</div></div>
        </div>
        <nav className="flex-1 overflow-y-auto">
          {meta.menu.map((it) => (
            <Link key={it.id} to={`/action/${firstLeaf(it).id}`} className={`flex items-center gap-2 px-3 py-1.5 ${it.id === app.id ? 'bg-[#e2e6ea] font-semibold' : 'hover:bg-[#e9ecef]'}`}>
              <Icon name={it.icon} />{it.label}
            </Link>
          ))}
        </nav>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print flex h-11 shrink-0 items-center gap-1 border-b border-line px-3" onMouseLeave={() => setOpen(null)}>
          <span className="mr-3 text-[17px] font-semibold">{app.label}</span>
          {app.children?.length === 1 && !app.children[0].children ? null : app.children?.map((it) => it.children ? (
            <div key={it.id} className="relative">
              <button className={`rounded px-2 py-1 hover:bg-[#f1f3f5] ${open === it.id ? 'bg-[#e9ecef]' : ''}`} onClick={() => setOpen(open === it.id ? null : it.id)}>{it.label}</button>
              {open === it.id && <Dropdown items={it.children} close={() => setOpen(null)} />}
            </div>
          ) : (
            <Link key={it.id} to={`/action/${it.id}`} className="rounded px-2 py-1 hover:bg-[#f1f3f5]">{it.label}</Link>
          ))}
          <Systray onLogout={logout} />
        </header>
        <main className="min-h-0 flex-1 overflow-auto">{children}</main>
      </div>
    </div>
  );
}

function useClickAway(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) close(); };
    document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h);
  }, [open]);
  return ref;
}

/** Top-right systray: Discuss (unread), Activities (late/today/future per document type), user menu. */
function Systray({ onLogout }: { onLogout: () => void }) {
  const meta = useMeta();
  const nav = useNavigate();
  const [open, setOpen] = useState<'acts' | 'user' | null>(null);
  const ref = useClickAway(!!open, () => setOpen(null));
  const tray = useQuery({ queryKey: ['systray'], queryFn: () => api<any>('GET', '/systray'), refetchInterval: 60000 });
  const discuss = meta.menu.find((m) => m.page === 'discuss');
  const acts: any[] = tray.data?.activities ?? [];
  const nActs = acts.reduce((n, a) => n + a.late + a.today, 0);
  const badge = (n: number) => n ? <span className="absolute -right-1 -top-1 rounded-full bg-primary px-1 text-[10px] leading-4 text-white">{n}</span> : null;
  const goActs = (model: string, filter?: string) => {
    setOpen(null);
    const today = new Date().toLocaleDateString('sv');
    const dom: any[] = [['res_model', '=', model], ['user_id', '=', meta.user.id], ['done', '=', false], ...(filter === 'late' ? [['date_deadline', '<', today]] : filter === 'today' ? [['date_deadline', '=', today]] : filter === 'future' ? [['date_deadline', '>', today]] : [])];
    nav(`/m/mail.activity?${qs({ domain: dom, title: 'Activities' })}`);
  };
  return (
    <div ref={ref} className="ml-auto flex items-center gap-1">
      {discuss && <Link to={`/action/${discuss.id}`} className="relative rounded p-1.5 hover:bg-[#f1f3f5]" title="Conversations"><Icon name="chat" />{badge(tray.data?.inbox ?? 0)}</Link>}
      <div className="relative">
        <button className="relative rounded p-1.5 hover:bg-[#f1f3f5]" title="Activities" aria-expanded={open === 'acts'} onClick={() => setOpen(open === 'acts' ? null : 'acts')}><Icon name="clock" />{badge(nActs)}</button>
        {open === 'acts' && (
          <div className="absolute right-0 top-full z-40 mt-1 w-80 rounded border border-line bg-white shadow-lg">
            {acts.map((a) => (
              <div key={a.res_model} className="flex items-center gap-2 border-b border-line px-3 py-2 last:border-0">
                <button className="min-w-0 flex-1 truncate text-left font-semibold hover:text-primary" onClick={() => goActs(a.res_model)}>{a.label}</button>
                <button className="text-red-600 hover:underline" onClick={() => goActs(a.res_model, 'late')}>{a.late} Late</button>
                <button className="text-amber-600 hover:underline" onClick={() => goActs(a.res_model, 'today')}>{a.today} Today</button>
                <button className="text-green-700 hover:underline" onClick={() => goActs(a.res_model, 'future')}>{a.future} Future</button>
              </div>
            ))}
            {!acts.length && <div className="px-3 py-6 text-center text-muted">Congratulations, you're done with your activities.</div>}
          </div>
        )}
      </div>
      <div className="relative">
        <button className="flex items-center gap-2 rounded px-1.5 py-1 hover:bg-[#f1f3f5]" aria-expanded={open === 'user'} onClick={() => setOpen(open === 'user' ? null : 'user')}>
          <Avatar name={meta.user.name} size={24} /><span className="hidden sm:inline">{meta.user.name}</span>
        </button>
        {open === 'user' && (
          <div className="absolute right-0 top-full z-40 mt-1 w-48 rounded border border-line bg-white py-1 shadow-lg">
            <button className="block w-full px-3 py-1 text-left hover:bg-[#f1f3f5]" onClick={() => { setOpen(null); nav(`/m/res.users/${meta.user.id}`); }}>Preferences</button>
            <div className="my-1 border-t border-line" />
            <button className="block w-full px-3 py-1 text-left hover:bg-[#f1f3f5]" onClick={onLogout}>Log out</button>
          </div>
        )}
      </div>
    </div>
  );
}

function Dropdown({ items, close }: { items: MenuItem[]; close: () => void }) {
  const render = (its: MenuItem[], depth: number): ReactNode => its.map((it) => it.children ? (
    <div key={it.id}><div className="px-3 pb-0.5 pt-2 text-[11px] font-bold uppercase tracking-wide text-muted" style={{ paddingLeft: 12 + depth * 10 }}>{it.label}</div>{render(it.children, depth + 1)}</div>
  ) : (
    <Link key={it.id} to={`/action/${it.id}`} onClick={close} className="block px-3 py-1 hover:bg-[#f1f3f5]" style={{ paddingLeft: 12 + depth * 10 }}>{it.label}</Link>
  ));
  return <div className="absolute left-0 top-full z-30 max-h-[75vh] min-w-56 overflow-y-auto rounded border border-line bg-white py-1 shadow-lg">{render(items, 0)}</div>;
}

function useLeaf() {
  const meta = useMeta();
  const { menuId } = useParams();
  return findMenu(meta.menu, menuId ?? '');
}

function Action() {
  const meta = useMeta();
  const leaf = useLeaf();
  if (!leaf) return <div className="p-8">Menu not found</div>;
  if (leaf.report) return <ReportPage key={leaf.id} name={leaf.report} />;
  if (leaf.page === 'discuss') return <Discuss />;
  if (leaf.page === 'calendar') return <CalendarPage />;
  if (leaf.page === 'reconcile') return <Reconcile />;
  if (leaf.page === 'json_import') return <JsonSpecImport />;
  if (leaf.page === 'journal_dashboard') return <JournalDashboard />;
  if (leaf.page === 'settings') return <SettingsPage key={leaf.id} />;
  if (leaf.form === 'company') return <FormView key="company" model="res.company" id={String(meta.company.id)} title={leaf.label} base={`/m/res.company`} />;
  if (!leaf.model) return null;
  return <ListView key={leaf.id} model={leaf.model} domain={leaf.domain ?? []} ctx={leaf.ctx} title={leaf.label} base={`/action/${leaf.id}`} defaultView={leaf.view} initialSearch={leaf.search} />;
}
/** a record opened from a page (e.g. the Accounting Dashboard): breadcrumb back to that page */
function ActionSubRecord() {
  const leaf = useLeaf();
  const { model, id } = useParams();
  const [sp] = useSearchParams();
  if (!leaf) return null;
  const ctx = sp.get('ctx') ? JSON.parse(sp.get('ctx')!) : undefined;
  return <FormView key={`${leaf.id}/${model}/${id}`} model={model!} id={id!} ctx={ctx} title={leaf.page === 'journal_dashboard' ? 'Accounting Dashboard' : leaf.label} base={`/action/${leaf.id}/m/${model}`} />;
}
function ActionRecord() {
  const leaf = useLeaf();
  const { id } = useParams();
  if (!leaf?.model) return null;
  return <FormView key={`${leaf.id}/${id}`} model={leaf.model} id={id!} ctx={leaf.ctx} title={leaf.label} base={`/action/${leaf.id}`} />;
}
function GenericList() {
  const { model } = useParams();
  const [sp] = useSearchParams();
  const meta = useMeta();
  const domain = sp.get('domain') ? JSON.parse(sp.get('domain')!) : [];
  const ctx = sp.get('ctx') ? JSON.parse(sp.get('ctx')!) : undefined;
  return <ListView key={`${model}?${sp.get('domain')}`} model={model!} domain={domain} ctx={ctx} title={sp.get('title') ?? meta.models[model!]?.label ?? model!} base={`/m/${model}`} />;
}
function GenericForm() {
  const { model, id } = useParams();
  const [sp] = useSearchParams();
  const meta = useMeta();
  const ctx = sp.get('ctx') ? JSON.parse(sp.get('ctx')!) : undefined;
  return <FormView key={`${model}/${id}`} model={model!} id={id!} ctx={ctx} title={meta.models[model!]?.label ?? model!} base={`/m/${model}`} />;
}
