import { useEffect, useState, useCallback } from 'react';
import { supabase } from '../supabase';
import { friendly } from '../errors';
import { useAuth } from '../auth';

const PAGE = 20;
const TYPES = { service: 'Service', shoot: 'Shoot', rehearsal: 'Rehearsal', meeting: 'Meeting', other: 'Other' };
const REMIND = [
  { m: 10080, l: '1 week before' }, { m: 1440, l: '1 day before' }, { m: 120, l: '2 hours before' },
  { m: 60, l: '1 hour before' }, { m: 30, l: '30 minutes before' },
];
const pad = (n) => String(n).padStart(2, '0');
const toInput = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const day = (iso) => new Date(iso).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
const time = (iso) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const blank = { type: 'service', title: '', description: '', venue: '', lat: '', lng: '', radius_m: 150, starts_at: '', ends_at: '', team_id: '', reminders: [1440, 120] };

export default function Calendar() {
  const { profile, isAdmin } = useAuth();
  const [rows, setRows] = useState([]);
  const [rem, setRem] = useState({});
  const [page, setPage] = useState(0);
  const [more, setMore] = useState(false);
  const [from, setFrom] = useState(today());
  const [msg, setMsg] = useState('');
  const [teams, setTeams] = useState([]);
  const [form, setForm] = useState(null); // null = closed
  const [editId, setEditId] = useState(null);
  const [busy, setBusy] = useState(false);
  const canPost = isAdmin || teams.length > 0;

  useEffect(() => {
    (async () => {
      const q = isAdmin
        ? supabase.from('teams').select('id,name').order('name')
        : supabase.from('team_members').select('team:team_id(id,name)').eq('profile_id', profile.id).eq('is_lead', true);
      const { data } = await q;
      setTeams(isAdmin ? data || [] : (data || []).map((r) => r.team).filter(Boolean));
    })();
  }, [isAdmin, profile.id]);

  const load = useCallback(async () => {
    let q = supabase.from('events').select('*, team:team_id(name)').order('starts_at', { ascending: true })
      .range(page * PAGE, page * PAGE + PAGE);
    if (from) q = q.gte('starts_at', new Date(`${from}T00:00:00`).toISOString());
    const { data, error } = await q;
    if (error) return setMsg(friendly(error));
    setMsg('');
    const list = data.slice(0, PAGE);
    setMore(data.length > PAGE);
    setRows(list);
    if (!list.length) return setRem({});
    const { data: r } = await supabase.from('event_reminders').select('event_id,minutes_before').in('event_id', list.map((e) => e.id));
    const map = {};
    (r || []).forEach((x) => { (map[x.event_id] ||= []).push(x.minutes_before); });
    setRem(map);
  }, [page, from]);
  useEffect(() => { load(); }, [load]);

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const mayManage = (ev) => isAdmin || (ev.team_id && teams.some((t) => t.id === ev.team_id));

  function locate() {
    if (!navigator.geolocation) return setMsg('This device cannot share its location.');
    navigator.geolocation.getCurrentPosition(
      (p) => setForm((f) => ({ ...f, lat: p.coords.latitude.toFixed(6), lng: p.coords.longitude.toFixed(6) })),
      () => setMsg('Could not get your location. Allow location access and try again.'),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  function edit(ev) {
    setEditId(ev.id);
    setForm({
      type: ev.type, title: ev.title, description: ev.description || '', venue: ev.venue || '',
      lat: ev.lat ?? '', lng: ev.lng ?? '', radius_m: ev.radius_m, starts_at: toInput(ev.starts_at),
      ends_at: toInput(ev.ends_at), team_id: ev.team_id || '', reminders: rem[ev.id] || [],
    });
    window.scrollTo({ top: 0 });
  }

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setMsg('');
    try {
      const row = {
        type: form.type, title: form.title.trim(), description: form.description.trim() || null,
        venue: form.venue.trim() || null, lat: form.lat === '' ? null : Number(form.lat),
        lng: form.lng === '' ? null : Number(form.lng), radius_m: Number(form.radius_m) || 150,
        starts_at: new Date(form.starts_at).toISOString(),
        ends_at: form.ends_at ? new Date(form.ends_at).toISOString() : null,
        team_id: form.team_id || null,
      };
      if ((row.lat === null) !== (row.lng === null)) throw new Error('Set both latitude and longitude, or neither.');
      let id = editId;
      if (editId) {
        const { error } = await supabase.from('events').update(row).eq('id', editId);
        if (error) throw error;
        await supabase.from('event_reminders').delete().eq('event_id', editId);
      } else {
        const { data, error } = await supabase.from('events').insert({ ...row, created_by: profile.id }).select('id').single();
        if (error) throw error;
        id = data.id;
      }
      if (form.reminders.length) {
        const { error } = await supabase.from('event_reminders').insert(form.reminders.map((m) => ({ event_id: id, minutes_before: m })));
        if (error) throw error;
      }
      setForm(null); setEditId(null); load();
    } catch (err) {
      setMsg(err.message?.startsWith('Set both') ? err.message : friendly(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove(ev) {
    if (!window.confirm(`Delete "${ev.title}"?`)) return;
    const { error } = await supabase.from('events').delete().eq('id', ev.id);
    if (error) return setMsg(friendly(error));
    load();
  }

  let lastDay = '';
  return (
    <section>
      <h1 className="display">Calendar</h1>
      {canPost && !form && <button className="btn" onClick={() => { setEditId(null); setForm({ ...blank, team_id: isAdmin ? '' : teams[0]?.id || '' }); }}>New event</button>}
      {form && (
        <form className="card" onSubmit={save}>
          <h2>{editId ? 'Edit event' : 'New event'}</h2>
          <label>Type
            <select value={form.type} onChange={set('type')}>{Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          </label>
          <label>Title<input value={form.title} maxLength={140} onChange={set('title')} required /></label>
          <label>Starts<input type="datetime-local" value={form.starts_at} onChange={set('starts_at')} required /></label>
          <label>Ends (optional)<input type="datetime-local" value={form.ends_at} min={form.starts_at} onChange={set('ends_at')} /></label>
          <label>Venue<input value={form.venue} maxLength={200} onChange={set('venue')} /></label>
          <label>Notes<textarea rows={3} value={form.description} maxLength={2000} onChange={set('description')} /></label>
          <label>Who is it for
            <select value={form.team_id} onChange={set('team_id')}>
              {isAdmin && <option value="">Everyone</option>}
              {teams.map((t) => <option key={t.id} value={t.id}>{t.name} only</option>)}
            </select>
          </label>
          <p className="hint">Attendance location (optional). Members will check in within this distance of the pin.</p>
          <button type="button" className="btn ghost" onClick={locate}>Use my current location</button>
          <div className="two">
            <label>Latitude<input inputMode="decimal" value={form.lat} onChange={set('lat')} /></label>
            <label>Longitude<input inputMode="decimal" value={form.lng} onChange={set('lng')} /></label>
          </div>
          <label>Check-in distance (metres)<input type="number" min={20} max={2000} value={form.radius_m} onChange={set('radius_m')} /></label>
          <p className="hint">Remind everyone invited:</p>
          {REMIND.map((r) => (
            <label className="check" key={r.m}>
              <input type="checkbox" checked={form.reminders.includes(r.m)}
                onChange={(e) => setForm({ ...form, reminders: e.target.checked ? [...form.reminders, r.m] : form.reminders.filter((x) => x !== r.m) })} />
              {r.l}
            </label>
          ))}
          {msg && <p className="msg" role="alert">{msg}</p>}
          <button className="btn" disabled={busy}>{busy ? 'Saving...' : 'Save event'}</button>
          <button type="button" className="btn ghost" onClick={() => { setForm(null); setEditId(null); setMsg(''); }}>Cancel</button>
        </form>
      )}
      <label className="inline">From
        <input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(0); }} />
      </label>
      {!form && msg && <p className="msg" role="alert">{msg}</p>}
      {rows.length === 0 && <p className="hint">No events from this date.</p>}
      {rows.map((ev) => {
        const d = day(ev.starts_at);
        const header = d !== lastDay ? <h3 className="dayhead">{d}</h3> : null;
        lastDay = d;
        return (
          <div key={ev.id}>
            {header}
            <article className="card">
              <div className="meta"><span className="chip">{TYPES[ev.type]}</span><span className="chip">{ev.team ? ev.team.name : 'Everyone'}</span></div>
              <h2>{ev.title}</h2>
              <p className="hint">{time(ev.starts_at)}{ev.ends_at ? ` – ${time(ev.ends_at)}` : ''}{ev.venue ? ` · ${ev.venue}` : ''}</p>
              {ev.description && <p className="body">{ev.description}</p>}
              {(rem[ev.id] || []).length > 0 && <p className="hint">Reminders: {[...rem[ev.id]].sort((a, b) => b - a).map((m) => REMIND.find((r) => r.m === m)?.l.replace(' before', '') || `${m} min`).join(', ')}</p>}
              {mayManage(ev) && (
                <div className="actions">
                  <button className="btn sm ghost" onClick={() => edit(ev)}>Edit</button>
                  <button className="btn sm ghost" onClick={() => remove(ev)}>Delete</button>
                </div>
              )}
            </article>
          </div>
        );
      })}
      <div className="pager">
        <button className="btn sm ghost" disabled={page === 0} onClick={() => setPage(page - 1)}>Earlier</button>
        <button className="btn sm ghost" disabled={!more} onClick={() => setPage(page + 1)}>Later</button>
      </div>
    </section>
  );
}
