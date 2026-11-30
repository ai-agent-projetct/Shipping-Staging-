import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, qs } from './api.ts';
import { useMeta } from './App.tsx';
import { Modal } from './fields.tsx';

type View = 'day' | 'week' | 'month' | 'year';
const DAY = 86400000;
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const weekStart = (d: Date) => addDays(startOfDay(d), -((d.getDay() + 6) % 7)); // Monday
const monthGridStart = (d: Date) => weekStart(new Date(d.getFullYear(), d.getMonth(), 1));
const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();
const hhmm = (d: Date) => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function range(view: View, d: Date): [Date, Date] {
  if (view === 'day') return [startOfDay(d), addDays(startOfDay(d), 1)];
  if (view === 'week') return [weekStart(d), addDays(weekStart(d), 7)];
  if (view === 'month') return [monthGridStart(d), addDays(monthGridStart(d), 42)];
  return [new Date(d.getFullYear(), 0, 1), new Date(d.getFullYear() + 1, 0, 1)];
}

function MiniMonth({ month, sel, onPick, marks }: { month: Date; sel?: Date; onPick: (d: Date) => void; marks?: Set<string> }) {
  const start = monthGridStart(month), today = new Date();
  return (
    <div className="text-[12px]">
      <div className="mb-1 text-center font-semibold">{month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</div>
      <div className="grid grid-cols-7 text-center text-muted">{WD.map((w) => <span key={w}>{w[0]}</span>)}</div>
      <div className="grid grid-cols-7 text-center">
        {Array.from({ length: 42 }, (_, i) => addDays(start, i)).map((d) => (
          <button key={d.toISOString()} onClick={() => onPick(d)}
            className={`m-px rounded py-0.5 ${d.getMonth() !== month.getMonth() ? 'text-[#ced4da]' : ''} ${sel && same(d, sel) ? 'bg-primary text-white' : same(d, today) ? 'font-bold text-primary' : 'hover:bg-[#e9ecef]'} ${marks?.has(d.toDateString()) ? 'underline decoration-2 decoration-primary' : ''}`}>{d.getDate()}</button>
        ))}
      </div>
    </div>
  );
}

/** Calendar app: meetings (calendar.event) in day / week / month / year views. */
export function CalendarPage() {
  const meta = useMeta();
  const nav = useNavigate();
  const [view, setView] = useState<View>('week');
  const [date, setDate] = useState(() => new Date());
  const [everybody, setEverybody] = useState(true);
  const [quick, setQuick] = useState<{ start: Date; allday: boolean } | null>(null);
  const [name, setName] = useState('');
  const [from, to] = range(view, date);
  const domain = [['start', '<', to.toISOString()], ['stop', '>=', from.toISOString()], ...(everybody ? [] : [['user_id', '=', meta.user.id]])];
  const q = useQuery({ queryKey: ['calendar', view, from.toISOString(), everybody], queryFn: () => api('GET', `/m/calendar.event?${qs({ domain, limit: 1000, order: 'start', fields: 'name,start,stop,allday,user_id,location' })}`) });
  const events: any[] = (q.data?.rows ?? []).map((e: any) => ({ ...e, s: new Date(e.start), e: new Date(e.stop ?? e.start) }));
  const on = (d: Date) => events.filter((e) => e.s < addDays(d, 1) && e.e >= startOfDay(d));
  const step = (n: number) => setDate(view === 'day' ? addDays(date, n) : view === 'week' ? addDays(date, 7 * n) : view === 'month' ? new Date(date.getFullYear(), date.getMonth() + n, 1) : new Date(date.getFullYear() + n, 0, 1));
  const create = async () => {
    if (!quick || !name.trim()) return;
    const start = quick.start, stop = new Date(start.getTime() + (quick.allday ? DAY - 60000 : 3600000));
    await api('POST', '/m/calendar.event', { name: name.trim(), start: start.toISOString(), stop: stop.toISOString(), allday: quick.allday, duration: quick.allday ? 24 : 1 });
    setQuick(null); setName(''); q.refetch();
  };
  const title = view === 'day' ? date.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
    : view === 'week' ? `${from.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} – ${addDays(to, -1).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`
    : view === 'month' ? date.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) : String(date.getFullYear());
  const chip = (e: any) => (
    <button key={e.id} className="block w-full truncate rounded bg-[#d6e4f7] px-1 text-left text-[11px] text-[#174a8b] hover:bg-[#c3d7f2]" title={e.name} onClick={(ev) => { ev.stopPropagation(); nav(`/m/calendar.event/${e.id}`); }}>
      {!e.allday && <b>{hhmm(e.s)} </b>}{e.name}
    </button>
  );
  const days = view === 'day' ? [startOfDay(date)] : Array.from({ length: 7 }, (_, i) => addDays(weekStart(date), i));
  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2">
        <div className="w-full text-[18px] text-[#495057]">Meetings</div>
        <button className="btn btn-primary" onClick={() => nav('/m/calendar.event/new')}>Create</button>
        <button className="btn" onClick={() => setDate(new Date())}>Today</button>
        <button className="btn px-2" aria-label="Previous" onClick={() => step(-1)}>‹</button>
        <button className="btn px-2" aria-label="Next" onClick={() => step(1)}>›</button>
        <span className="ml-2 font-semibold">{title}</span>
        <div className="ml-auto flex" role="group" aria-label="Calendar view">
          {(['day', 'week', 'month', 'year'] as View[]).map((v) => <button key={v} className={`btn -ml-px rounded-none capitalize first:rounded-l last:rounded-r ${view === v ? 'bg-[#e9ecef]' : ''}`} aria-pressed={view === v} onClick={() => setView(v)}>{v}</button>)}
        </div>
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1 overflow-auto">
          {(view === 'day' || view === 'week') && (
            <div className="min-w-[640px]">
              <div className="sticky top-0 z-10 grid border-b border-line bg-white" style={{ gridTemplateColumns: `56px repeat(${days.length}, 1fr)` }}>
                <div />{days.map((d) => <div key={d.toISOString()} className={`border-l border-line py-1 text-center ${same(d, new Date()) ? 'font-bold text-primary' : ''}`}>{d.toLocaleDateString(undefined, { weekday: 'short' })} {d.getDate()}</div>)}
                <div className="text-right text-[11px] text-muted">all day</div>
                {days.map((d) => <div key={`a${d.toISOString()}`} className="min-h-6 cursor-pointer border-l border-t border-line p-0.5" onClick={() => setQuick({ start: d, allday: true })}>{on(d).filter((e) => e.allday).map(chip)}</div>)}
              </div>
              <div className="relative grid" style={{ gridTemplateColumns: `56px repeat(${days.length}, 1fr)` }}>
                <div>{Array.from({ length: 24 }, (_, h) => <div key={h} className="h-12 pr-1 text-right text-[11px] text-muted">{String(h).padStart(2, '0')}:00</div>)}</div>
                {days.map((d) => (
                  <div key={d.toISOString()} className="relative border-l border-line">
                    {Array.from({ length: 24 }, (_, h) => <div key={h} className="h-12 cursor-pointer border-t border-[#f1f3f5] hover:bg-[#f8f9fa]" onClick={() => setQuick({ start: new Date(d.getFullYear(), d.getMonth(), d.getDate(), h), allday: false })} />)}
                    {on(d).filter((e) => !e.allday).map((e) => {
                      const s = Math.max(e.s.getTime(), d.getTime()), en = Math.min(e.e.getTime(), addDays(d, 1).getTime());
                      const top = ((s - d.getTime()) / 3600000) * 48, h = Math.max(20, ((en - s) / 3600000) * 48);
                      return <button key={e.id} className="absolute left-0.5 right-0.5 overflow-hidden rounded border-l-4 border-primary bg-[#d6e4f7] px-1 text-left text-[11px] text-[#174a8b]" style={{ top, height: h }}
                        onClick={() => nav(`/m/calendar.event/${e.id}`)}><b>{hhmm(e.s)} - {hhmm(e.e)}</b><div className="truncate">{e.name}</div></button>;
                    })}
                  </div>
                ))}
              </div>
            </div>
          )}
          {view === 'month' && (
            <div className="grid h-full min-h-[480px] grid-cols-7" style={{ gridTemplateRows: 'auto repeat(6, 1fr)' }}>
              {WD.map((w) => <div key={w} className="border-b border-line py-1 text-center font-semibold">{w}</div>)}
              {Array.from({ length: 42 }, (_, i) => addDays(from, i)).map((d) => (
                <div key={d.toISOString()} className={`cursor-pointer border-b border-r border-line p-1 ${d.getMonth() !== date.getMonth() ? 'bg-[#f8f9fa] text-muted' : ''}`} onClick={() => setQuick({ start: new Date(d.getFullYear(), d.getMonth(), d.getDate(), 9), allday: false })}>
                  <div className={`text-right text-[12px] ${same(d, new Date()) ? 'font-bold text-primary' : ''}`}>{d.getDate()}</div>
                  <div className="space-y-0.5">{on(d).slice(0, 4).map(chip)}{on(d).length > 4 && <div className="text-[11px] text-muted">+{on(d).length - 4} more</div>}</div>
                </div>
              ))}
            </div>
          )}
          {view === 'year' && (
            <div className="grid grid-cols-1 gap-6 p-4 sm:grid-cols-2 lg:grid-cols-4">
              {Array.from({ length: 12 }, (_, m) => new Date(date.getFullYear(), m, 1)).map((m) => (
                <MiniMonth key={m.getMonth()} month={m} marks={new Set(events.map((e) => e.s.toDateString()))} onPick={(d) => { setDate(d); setView('day'); }} />
              ))}
            </div>
          )}
        </div>
        <aside className="hidden w-60 shrink-0 space-y-4 overflow-y-auto border-l border-line p-3 md:block">
          <MiniMonth month={new Date(date.getFullYear(), date.getMonth(), 1)} sel={date} onPick={setDate} />
          <div>
            <div className="mb-1 font-semibold">Attendees</div>
            <label className="flex items-center gap-2"><input type="checkbox" checked readOnly /> {meta.user.name}</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={everybody} onChange={(e) => setEverybody(e.target.checked)} /> Everybody's calendars</label>
          </div>
        </aside>
      </div>
      {quick && (
        <Modal title="New Event" onClose={() => setQuick(null)} footer={<><button className="btn btn-primary" onClick={create}>Create</button>
          <button className="btn" onClick={() => nav(`/m/calendar.event/new?ctx=${encodeURIComponent(JSON.stringify({ start: quick.start.toISOString(), allday: quick.allday }))}`)}>Edit</button>
          <button className="btn" onClick={() => setQuick(null)}>Cancel</button></>}>
          <div className="grid-form"><label>Meeting Subject</label><input autoFocus className="inp inp-req" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && create()} /></div>
          <div className="mt-2 text-muted">{quick.allday ? quick.start.toLocaleDateString() : quick.start.toLocaleString()}</div>
        </Modal>
      )}
    </div>
  );
}
