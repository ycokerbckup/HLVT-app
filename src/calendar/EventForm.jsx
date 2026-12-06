import { useState } from 'react';
import { supabase } from '../supabase';
import { friendly } from '../errors';
import Sheet from '../components/Sheet';
import { TYPES, toInput, parseCoords } from './lib';

export default function EventForm({ event, date, teams, venues, isAdmin, profile, onClose, onSaved }) {
  const generated = !!event?.template_id; // service days: times come from the weekly event
  const [f, setF] = useState(() => event ? {
    type: event.type, title: event.title, description: event.description || '', venue_id: event.venue_id || '', venue: event.venue || '',
    lat: event.lat ?? '', lng: event.lng ?? '', radius_m: event.radius_m, starts_at: toInput(event.starts_at),
    call_at: toInput(event.call_at), ends_at: toInput(event.ends_at), team_id: event.team_id || '',
  } : {
    type: 'meeting', title: '', description: '', venue_id: '', venue: '', lat: '', lng: '', radius_m: 150,
    starts_at: `${date}T18:00`, call_at: '', ends_at: '', team_id: isAdmin ? '' : teams[0]?.id || '',
  });
  const [paste, setPaste] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  function pickVenue(e) {
    const v = venues.find((x) => x.id === e.target.value);
    setF(v ? { ...f, venue_id: v.id, venue: v.name, lat: String(v.lat), lng: String(v.lng), radius_m: v.radius_m } : { ...f, venue_id: '' });
  }
  function applyPaste() {
    const c = parseCoords(paste);
    if (!c) return setMsg('Could not read that. Paste coordinates like 6.4474, 3.4723 or a full Google Maps link.');
    setMsg(''); setF({ ...f, venue_id: '', ...c }); setPaste('');
  }
  function locate() {
    if (!navigator.geolocation) return setMsg('This device cannot share its location.');
    navigator.geolocation.getCurrentPosition(
      (p) => setF((x) => ({ ...x, venue_id: '', lat: p.coords.latitude.toFixed(6), lng: p.coords.longitude.toFixed(6) })),
      () => setMsg('Could not get your location. Allow location access and try again.'),
      { enableHighAccuracy: true, timeout: 10000 });
  }

  async function save(e) {
    e.preventDefault();
    setBusy(true); setMsg('');
    const row = {
      type: f.type, title: f.title.trim(), description: f.description.trim() || null, venue: f.venue.trim() || null,
      venue_id: f.venue_id || null, lat: f.lat === '' ? null : Number(f.lat), lng: f.lng === '' ? null : Number(f.lng),
      radius_m: Number(f.radius_m) || 150, team_id: f.team_id || null,
    };
    if (!generated) {
      row.starts_at = new Date(f.starts_at).toISOString();
      row.call_at = f.call_at ? new Date(f.call_at).toISOString() : null;
      row.ends_at = f.ends_at ? new Date(f.ends_at).toISOString() : null;
      if (row.call_at && row.call_at > row.starts_at) { setBusy(false); return setMsg('Set the call time at or before the start time.'); }
    }
    if ((row.lat === null) !== (row.lng === null)) { setBusy(false); return setMsg('Set both latitude and longitude, or neither.'); }
    const { error } = event
      ? await supabase.from('events').update(row).eq('id', event.id)
      : await supabase.from('events').insert({ ...row, created_by: profile.id });
    setBusy(false);
    if (error) return setMsg(friendly(error));
    onSaved();
  }

  return (
    <Sheet open onClose={onClose} title={event ? 'Edit event' : 'New event'}
      footer={<><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button form="event-form" className="btn" disabled={busy}>{busy ? 'Saving...' : 'Save'}</button></>}>
      <form id="event-form" className="stack" onSubmit={save}>
        {generated && <p className="note">This is a weekly event. Edits here change this week only. Service times are set in Venues and weekly events.</p>}
        <label>Title<input value={f.title} maxLength={140} onChange={set('title')} required /></label>
        <label>Type<select value={f.type} onChange={set('type')}>{Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        {!generated && (
          <>
            <label>Starts<input type="datetime-local" value={f.starts_at} onChange={set('starts_at')} required /></label>
            <label>Call time (optional)<input type="datetime-local" value={f.call_at} max={f.starts_at} onChange={set('call_at')} /></label>
            <label>Ends (optional)<input type="datetime-local" value={f.ends_at} min={f.starts_at} onChange={set('ends_at')} /></label>
          </>
        )}
        <label>Venue
          <select value={f.venue_id} onChange={pickVenue}>
            <option value="">Other place</option>
            {venues.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
        </label>
        {!f.venue_id && (
          <>
            <label>Place name<input value={f.venue} maxLength={200} onChange={set('venue')} /></label>
            <label>Paste coordinates or a Google Maps link<input value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="6.4474, 3.4723" /></label>
            <div className="row-actions">
              <button type="button" className="btn sm" onClick={applyPaste} disabled={!paste.trim()}>Use these</button>
              <button type="button" className="btn sm ghost" onClick={locate}>Use my location</button>
            </div>
          </>
        )}
        <p className="hint">{f.lat !== '' && f.lng !== '' ? `Check-in pin set (${f.lat}, ${f.lng}), within ${f.radius_m} m.` : 'No check-in pin. Attendance will not use location for this event.'}</p>
        <label>Notes<textarea rows={3} value={f.description} maxLength={2000} onChange={set('description')} /></label>
        <label>Who is it for
          <select value={f.team_id} onChange={set('team_id')}>
            {isAdmin && <option value="">Everyone</option>}
            {teams.map((t) => <option key={t.id} value={t.id}>{t.name} only</option>)}
          </select>
        </label>
        {msg && <p className="msg" role="alert">{msg}</p>}
      </form>
    </Sheet>
  );
}
