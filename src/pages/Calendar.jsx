import { useEffect, useState, useCallback, useMemo } from 'react';
import { supabase } from '../supabase';
import { friendly } from '../errors';
import { useAuth } from '../auth';
import PageHead from '../components/PageHead';
import Sheet from '../components/Sheet';
import { IconChevron, IconPlus, IconGear, IconEdit, IconTrash } from '../components/icons';
import Roster from '../calendar/Roster';
import Attendance from '../calendar/Attendance';
import EventForm from '../calendar/EventForm';
import Settings from '../calendar/Settings';
import { TYPES, REMIND, ymd, fmtTime, fmtDay } from '../calendar/lib';

const WD = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

export default function Calendar() {
  const { profile, isAdmin } = useAuth();
  const [cursor, setCursor] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [selected, setSelected] = useState(() => ymd(new Date()));
  const [events, setEvents] = useState([]);
  const [mine, setMine] = useState({});
  const [teams, setTeams] = useState([]);
  const [venues, setVenues] = useState([]);
  const [msg, setMsg] = useState('');
  const [openId, setOpenId] = useState(null);
  const [form, setForm] = useState(null); // {event?} | {}
  const [settings, setSettings] = useState(false);
  const canPost = isAdmin || teams.length > 0;

  // grid covers whole weeks around the month
  const days = useMemo(() => {
    const start = new Date(cursor.getFullYear(), cursor.getMonth(), 1 - cursor.getDay());
    const end = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0);
    const n = Math.ceil((cursor.getDay() + end.getDate()) / 7) * 7;
    return Array.from({ length: n }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
  }, [cursor]);

  const loadVenues = useCallback(async () => {
    const { data } = await supabase.from('venues').select('*').order('name');
    setVenues(data || []);
  }, []);

  useEffect(() => {
    loadVenues();
    (async () => {
      const q = isAdmin
        ? supabase.from('teams').select('id,name').order('name')
        : supabase.from('team_members').select('team:team_id(id,name)').eq('profile_id', profile.id).eq('is_lead', true);
      const { data } = await q;
      setTeams(isAdmin ? data || [] : (data || []).map((r) => r.team).filter(Boolean));
    })();
  }, [isAdmin, profile.id, loadVenues]);

  const load = useCallback(async () => {
    const from = days[0];
    const to = new Date(days[days.length - 1].getFullYear(), days[days.length - 1].getMonth(), days[days.length - 1].getDate() + 1);
    const { data, error } = await supabase.from('events').select('*, team:team_id(name)')
      .gte('starts_at', from.toISOString()).lt('starts_at', to.toISOString()).order('starts_at');
    if (error) return setMsg(friendly(error));
    setMsg('');
    setEvents(data);
    if (!data.length) return setMine({});
    const { data: r } = await supabase.from('event_reminders').select('event_id,minutes_before').in('event_id', data.map((e) => e.id));
    const map = {};
    (r || []).forEach((x) => { (map[x.event_id] ||= []).push(x.minutes_before); });
    setMine(map);
  }, [days]);
  useEffect(() => { load(); }, [load]);

  const byDay = useMemo(() => {
    const m = {};
    events.forEach((e) => { (m[ymd(new Date(e.starts_at))] ||= []).push(e); });
    return m;
  }, [events]);

  const goMonth = (delta) => {
    const c = new Date(cursor.getFullYear(), cursor.getMonth() + delta, 1);
    setCursor(c);
    setSelected(ymd(c));
  };
  const goToday = () => { const d = new Date(); setCursor(new Date(d.getFullYear(), d.getMonth(), 1)); setSelected(ymd(d)); };

  const todayKey = ymd(new Date());
  const open = events.find((e) => e.id === openId);
  const mayManage = (ev) => isAdmin || (ev.team_id && teams.some((t) => t.id === ev.team_id));
  const dayEvents = byDay[selected] || [];

  async function toggleRemind(ev, m) {
    const on = (mine[ev.id] || []).includes(m);
    const { error } = on
      ? await supabase.from('event_reminders').delete().eq('event_id', ev.id).eq('profile_id', profile.id).eq('minutes_before', m)
      : await supabase.from('event_reminders').insert({ event_id: ev.id, profile_id: profile.id, minutes_before: m });
    if (error) return setMsg(friendly(error));
    setMine({ ...mine, [ev.id]: on ? mine[ev.id].filter((x) => x !== m) : [...(mine[ev.id] || []), m] });
  }
  async function remove(ev) {
    if (!window.confirm(`Delete "${ev.title}"?`)) return;
    const { error } = await supabase.from('events').delete().eq('id', ev.id);
    if (error) return setMsg(friendly(error));
    setOpenId(null);
    load();
  }

  const actions = isAdmin && (
    <div className="head-actions">
      <button className="icon-btn" aria-label="Settings" title="Settings" onClick={() => setSettings(true)}><IconGear /></button>
    </div>
  );
  const onThisMonth = cursor.getFullYear() === new Date().getFullYear() && cursor.getMonth() === new Date().getMonth();

  return (
    <section className="stack">
      <PageHead eyebrow="Schedule" title="Calendar" action={actions} />

      <div className="group plain">
      <div className="cal-bar">
        <button className="icon-btn" aria-label="Previous month" onClick={() => goMonth(-1)}><IconChevron dir="left" /></button>
        <h2 className="cal-title">
          {cursor.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}
          {!onThisMonth && <button className="link-btn" onClick={goToday}>Today</button>}
        </h2>
        <button className="icon-btn" aria-label="Next month" onClick={() => goMonth(1)}><IconChevron /></button>
      </div>

      <div className="cal" role="grid" aria-label="Month">
        {WD.map((d, i) => <div className="cal-wd" key={i} role="columnheader">{d}</div>)}
        {days.map((d) => {
          const k = ymd(d);
          const list = byDay[k] || [];
          const cls = ['cal-day', d.getMonth() !== cursor.getMonth() && 'out', k === todayKey && 'today', k === selected && 'sel'].filter(Boolean).join(' ');
          return (
            <button key={k} className={cls} onClick={() => setSelected(k)} aria-pressed={k === selected}
              aria-label={`${d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}${list.length ? `, ${list.length} event${list.length > 1 ? 's' : ''}` : ''}`}>
              <span className="num">{d.getDate()}</span>
              <span className="dots">
                {list.slice(0, 3).map((e) => <i key={e.id} className={e.type === 'service' ? 'dot' : 'dot ring'} />)}
              </span>
            </button>
          );
        })}
      </div>
      </div>

      {msg && <p className="msg" role="alert">{msg}</p>}

      <h2 className="agenda-title">{new Date(`${selected}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</h2>
      {dayEvents.length === 0 && <p className="empty">Nothing scheduled.</p>}
      {dayEvents.length > 0 && (
        <div className="group">
          {dayEvents.map((ev) => (
            <button key={ev.id} className="item pad" onClick={() => setOpenId(ev.id)}>
              <span className="item-main">
                <strong>{ev.title}</strong>
                <span className="hint">
                  {ev.sessions.length > 0 ? `${ev.sessions.length} service${ev.sessions.length > 1 ? 's' : ''}` : fmtTime(ev.starts_at)}
                  {ev.venue ? ` · ${ev.venue}` : ''}
                </span>
              </span>
              <span className="chip">{ev.team ? ev.team.name : TYPES[ev.type]}</span>
              <IconChevron />
            </button>
          ))}
        </div>
      )}
      {canPost && <button className="fab" aria-label="New event" onClick={() => setForm({})}><IconPlus /></button>}

      <Sheet open={!!open} onClose={() => setOpenId(null)} title={open?.title || ''}
        actions={open && mayManage(open) && (
          <>
            <button className="icon-btn" aria-label="Edit event" onClick={() => { setForm({ event: open }); setOpenId(null); }}><IconEdit /></button>
            <button className="icon-btn danger" aria-label="Delete event" onClick={() => remove(open)}><IconTrash /></button>
          </>
        )}>
        {open && (
          <div className="stack">
            {open.image_path && <img className="ev-cover" src={supabase.storage.from('event-images').getPublicUrl(open.image_path).data.publicUrl} alt="" />}
            <div className="meta">
              <span className="chip">{TYPES[open.type]}</span>
              <span className="chip">{open.team ? open.team.name : 'Everyone'}</span>
            </div>
            <p className="detail-day">{fmtDay(open.starts_at)}{open.sessions.length === 0 && ` · ${fmtTime(open.starts_at)}${open.ends_at ? ` to ${fmtTime(open.ends_at)}` : ''}`}</p>
            {open.series_id && events.filter((x) => x.series_id === open.series_id && x.id !== open.id).length > 0 && (
              <p className="hint">Also on {events.filter((x) => x.series_id === open.series_id && x.id !== open.id).map((x) => new Date(x.starts_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })).join(', ')}</p>
            )}
            {open.call_at && open.sessions.length === 0 && <p className="hint"><strong>Call time {fmtTime(open.call_at)}</strong></p>}
            {open.venue && (
              <div>
                <p>{open.venue}</p>
                {open.lat != null && <a className="link-btn" href={`https://www.google.com/maps?q=${open.lat},${open.lng}`} target="_blank" rel="noreferrer" style={{ paddingLeft: 0 }}>Open in Maps</a>}
              </div>
            )}
            {open.sessions.length > 0 && (
              <div className="stack">
                <p className="label">Services</p>
                <div className="group">
                  {open.sessions.map((s) => (
                    <div className="item static" key={s.no}>
                      <strong className="grow">{s.label}</strong>
                      <span className="hint">{s.call_at ? `Call ${fmtTime(s.call_at)} · ` : ''}Starts {fmtTime(s.starts_at)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {open.description && <p className="body">{open.description}</p>}
            {new Date(open.starts_at) > new Date() && (
              <div>
                <p className="label">Remind me</p>
                <div className="chips">
                  {REMIND.map((r) => {
                    const on = (mine[open.id] || []).includes(r.m);
                    return <button key={r.m} type="button" aria-pressed={on} className={on ? 'pill on' : 'pill'} onClick={() => toggleRemind(open, r.m)}>{r.l}</button>;
                  })}
                </div>
              </div>
            )}
            <Roster key={open.id} event={open} canManage={mayManage(open)} meId={profile.id} />
            <Attendance key={`a-${open.id}`} event={open} canManage={mayManage(open)} meId={profile.id} />
          </div>
        )}
      </Sheet>

      {form && (
        <EventForm event={form.event} date={selected} teams={teams} venues={venues} isAdmin={isAdmin} profile={profile}
          onClose={() => setForm(null)} onSaved={() => { setForm(null); load(); }} />
      )}
      {settings && (
        <Settings venues={venues} teams={teams} reloadVenues={loadVenues} onClose={() => { setSettings(false); load(); }} />
      )}
    </section>
  );
}
