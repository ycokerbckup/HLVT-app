import { useEffect, useState, useCallback } from 'react';
import { supabase } from '../supabase';
import { friendly } from '../errors';
import { useAuth } from '../auth';

const PAGE = 20;
const TYPES = { service: 'Service', shoot: 'Shoot', rehearsal: 'Rehearsal', meeting: 'Meeting', other: 'Other' };
const REMIND = [
  { m: 10080, l: '1 week' }, { m: 1440, l: '1 day' }, { m: 120, l: '2 hours' }, { m: 60, l: '1 hour' }, { m: 30, l: '30 min' },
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
const blank = { type: 'service', title: '', description: '', venue_id: '', venue: '', lat: '', lng: '', radius_m: 150, starts_at: '', ends_at: '', team_id: '' };

// Accepts "6.4474, 3.4723" or a long Google Maps link. Short links (maps.app.goo.gl) cannot be read.
export function parseCoords(text) {
  const t = decodeURIComponent((text || '').trim());
  const pats = [
    /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/,
    /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/,
    /[?&](?:q|ll|query|destination)=(-?\d+(?:\.\d+)?)[, ](-?\d+(?:\.\d+)?)/,
    /^(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)$/,
  ];
  for (const re of pats) {
    const m = t.match(re);
    if (m) {
      const lat = Number(m[1]), lng = Number(m[2]);
      if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat: lat.toFixed(6), lng: lng.toFixed(6) };
    }
  }
  return null;
}

export default function Calendar() {
  const { profile, isAdmin } = useAuth();
  const [rows, setRows] = useState([]);
  const [mine, setMine] = useState({}); // event id -> my reminder minutes
  const [venues, setVenues] = useState([]);
  const [page, setPage] = useState(0);
  const [more, setMore] = useState(false);
  const [from, setFrom] = useState(today());
  const [msg, setMsg] = useState('');
  const [teams, setTeams] = useState([]);
  const [form, setForm] = useState(null);
  const [editId, setEditId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [paste, setPaste] = useState('');
  const [showVenues, setShowVenues] = useState(false);
  const [vf, setVf] = useState({ name: '', paste: '', radius_m: 150 });
  const canPost = isAdmin || teams.length > 0;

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
    let q = supabase.from('events').select('*, team:team_id(name)').order('starts_at', { ascending: true })
      .range(page * PAGE, page * PAGE + PAGE);
    if (from) q = q.gte('starts_at', new Date(`${from}T00:00:00`).toISOString());
    const { data, error } = await q;
    if (error) return setMsg(friendly(error));
    setMsg('');
    const list = data.slice(0, PAGE);
    setMore(data.length > PAGE);
    setRows(list);
    if (!list.length) return setMine({});
    const { data: r } = await supabase.from('event_reminders').select('event_id,minutes_before').in('event_id', list.map((e) => e.id));
    const map = {};
    (r || []).forEach((x) => { (map[x.event_id] ||= []).push(x.minutes_before); });
    setMine(map);
  }, [page, from]);
  useEffect(() => { load(); }, [load]);

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const mayManage = (ev) => isAdmin || (ev.team_id && teams.some((t) => t.id === ev.team_id));

  function pickVenue(e) {
    const v = venues.find((x) => x.id === e.target.value);
    setForm(v ? { ...form, venue_id: v.id, venue: v.name, lat: String(v.lat), lng: String(v.lng), radius_m: v.radius_m }
      : { ...form, venue_id: '' });
  }
  function applyPaste() {
    const c = parseCoords(paste);
    if (!c) return setMsg('Could not read that. Paste coordinates like 6.4474, 3.4723 or a full Google Maps link.');
    setMsg('');
    setForm({ ...form, venue_id: '', ...c });
    setPaste('');
  }
  function locate() {
    if (!navigator.geolocation) return setMsg('This device cannot share its location.');
    navigator.geolocation.getCurrentPosition(
      (p) => setForm((f) => ({ ...f, venue_id: '', lat: p.coords.latitude.toFixed(6), lng: p.coords.longitude.toFixed(6) })),
      () => setMsg('Could not get your location. Allow location access and try again.'),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  function edit(ev) {
    setEditId(ev.id);
    setForm({
      type: ev.type, title: ev.title, description: ev.description || '', venue_id: ev.venue_id || '', venue: ev.venue || '',
      lat: ev.lat ?? '', lng: ev.lng ?? '', radius_m: ev.radius_m, starts_at: toInput(ev.starts_at),
      ends_at: toInput(ev.ends_at), team_id: ev.team_id || '',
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
        venue: form.venue.trim() || null, venue_id: form.venue_id || null,
        lat: form.lat === '' ? null : Number(form.lat), lng: form.lng === '' ? null : Number(form.lng),
        radius_m: Number(form.radius_m) || 150, starts_at: new Date(form.starts_at).toISOString(),
        ends_at: form.ends_at ? new Date(form.ends_at).toISOString() : null, team_id: form.team_id || null,
      };
      if ((row.lat === null) !== (row.lng === null)) throw new Error('Set both latitude and longitude, or neither.');
      const { error } = editId
        ? await supabase.from('events').update(row).eq('id', editId)
        : await supabase.from('events').insert({ ...row, created_by: profile.id });
      if (error) throw error;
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

  async function toggleRemind(ev, m) {
    const on = (mine[ev.id] || []).includes(m);
    const { error } = on
      ? await supabase.from('event_reminders').delete().eq('event_id', ev.id).eq('profile_id', profile.id).eq('minutes_before', m)
      : await supabase.from('event_reminders').insert({ event_id: ev.id, profile_id: profile.id, minutes_before: m });
    if (error) return setMsg(friendly(error));
    setMine({ ...mine, [ev.id]: on ? mine[ev.id].filter((x) => x !== m) : [...(mine[ev.id] || []), m] });
  }

  async function addVenue(e) {
    e.preventDefault();
    const c = parseCoords(vf.paste);
    if (!c) return setMsg('Could not read the coordinates. Paste 6.4474, 3.4723 or a full Google Maps link.');
    const { error } = await supabase.from('venues').insert({ name: vf.name.trim(), lat: Number(c.lat), lng: Number(c.lng), radius_m: Number(vf.radius_m) || 150 });
    if (error) return setMsg(/duplicate|unique/i.test(error.message) ? 'A venue with that name already exists.' : friendly(error));
    setMsg('');
    setVf({ name: '', paste: '', radius_m: 150 });
    loadVenues();
  }
  async function removeVenue(v) {
    if (!window.confirm(`Delete venue "${v.name}"? Existing events keep their location.`)) return;
    const { error } = await supabase.from('venues').delete().eq('id', v.id);
    if (error) return setMsg(friendly(error));
    loadVenues();
  }

  let lastDay = '';
  const now = Date.now();
  return (
    <section>
      <h1 className="display">Calendar</h1>
      {canPost && !form && <button className="btn" onClick={() => { setEditId(null); setForm({ ...blank, team_id: isAdmin ? '' : teams[0]?.id || '' }); }}>New event</button>}
      {isAdmin && !form && (
        <button className="btn ghost" onClick={() => setShowVenues(!showVenues)}>{showVenues ? 'Hide venues' : 'Manage venues'}</button>
      )}
      {isAdmin && showVenues && !form && (
        <div className="card">
          <h2>Venues</h2>
          {venues.length === 0 && <p className="hint">No venues yet.</p>}
          {venues.map((v) => (
            <div className="row2" key={v.id}>
              <span>{v.name}<span className="hint"> · {v.lat.toFixed(4)}, {v.lng.toFixed(4)} · {v.radius_m} m</span></span>
              <button className="btn sm ghost" onClick={() => removeVenue(v)}>Delete</button>
            </div>
          ))}
          <form onSubmit={addVenue} style={{ marginTop: 12 }}>
            <label>Venue name<input value={vf.name} maxLength={120} onChange={(e) => setVf({ ...vf, name: e.target.value })} required /></label>
            <label>Coordinates or Google Maps link<input value={vf.paste} onChange={(e) => setVf({ ...vf, paste: e.target.value })} placeholder="6.4474, 3.4723" required /></label>
            <label>Check-in distance (metres)<input type="number" min={20} max={2000} value={vf.radius_m} onChange={(e) => setVf({ ...vf, radius_m: e.target.value })} /></label>
            <button className="btn">Save venue</button>
          </form>
        </div>
      )}
      {form && (
        <form className="card" onSubmit={save}>
          <h2>{editId ? 'Edit event' : 'New event'}</h2>
          <label>Type
            <select value={form.type} onChange={set('type')}>{Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          </label>
          <label>Title<input value={form.title} maxLength={140} onChange={set('title')} required /></label>
          <label>Starts<input type="datetime-local" value={form.starts_at} onChange={set('starts_at')} required /></label>
          <label>Ends (optional)<input type="datetime-local" value={form.ends_at} min={form.starts_at} onChange={set('ends_at')} /></label>
          <label>Venue
            <select value={form.venue_id} onChange={pickVenue}>
              <option value="">Other / custom place</option>
              {venues.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
          </label>
          {!form.venue_id && (
            <>
              <label>Place name<input value={form.venue} maxLength={200} onChange={set('venue')} /></label>
              <label>Paste coordinates or a Google Maps link
                <input value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="6.4474, 3.4723" />
              </label>
              <div className="actions">
                <button type="button" className="btn sm" onClick={applyPaste} disabled={!paste.trim()}>Use these</button>
                <button type="button" className="btn sm ghost" onClick={locate}>Use my location</button>
              </div>
            </>
          )}
          <p className="hint">{form.lat !== '' && form.lng !== '' ? `Check-in pin: ${form.lat}, ${form.lng} (within ${form.radius_m} m)` : 'No check-in pin set. Attendance will not use location for this event.'}</p>
          {!form.venue_id && form.lat !== '' && (
            <label>Check-in distance (metres)<input type="number" min={20} max={2000} value={form.radius_m} onChange={set('radius_m')} /></label>
          )}
          <label>Notes<textarea rows={3} value={form.description} maxLength={2000} onChange={set('description')} /></label>
          <label>Who is it for
            <select value={form.team_id} onChange={set('team_id')}>
              {isAdmin && <option value="">Everyone</option>}
              {teams.map((t) => <option key={t.id} value={t.id}>{t.name} only</option>)}
            </select>
          </label>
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
        const upcoming = new Date(ev.starts_at).getTime() > now;
        return (
          <div key={ev.id}>
            {header}
            <article className="card">
              <div className="meta"><span className="chip">{TYPES[ev.type]}</span><span className="chip">{ev.team ? ev.team.name : 'Everyone'}</span></div>
              <h2>{ev.title}</h2>
              <p className="hint">{time(ev.starts_at)}{ev.ends_at ? ` – ${time(ev.ends_at)}` : ''}{ev.venue ? ` · ${ev.venue}` : ''}</p>
              {ev.description && <p className="body">{ev.description}</p>}
              {upcoming && (
                <div>
                  <p className="hint">Remind me:</p>
                  <div className="chips">
                    {REMIND.map((r) => {
                      const on = (mine[ev.id] || []).includes(r.m);
                      return <button key={r.m} type="button" aria-pressed={on} className={on ? 'pill on' : 'pill'} onClick={() => toggleRemind(ev, r.m)}>{r.l}</button>;
                    })}
                  </div>
                </div>
              )}
              {mayManage(ev) && (
                <div className="actions" style={{ marginTop: 10 }}>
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
