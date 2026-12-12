import Switch from '../components/Switch.jsx';
import { useState } from 'react';
import { supabase } from '../supabase';
import { friendly } from '../errors';
import Sheet from '../components/Sheet';
import ImageCropper from '../components/ImageCropper';
import { TYPES, toInput, parseCoords } from './lib';

export default function EventForm({ event, date, teams, venues, isAdmin, profile, onClose, onSaved }) {
  const generated = !!event?.template_id; // service days: times come from the weekly event
  const [f, setF] = useState(() => event ? {
    type: event.type, title: event.title, description: event.description || '', venue_id: event.venue_id || '', is_online: !!event.is_online, venue: event.venue || '',
    lat: event.lat ?? '', lng: event.lng ?? '', radius_m: event.radius_m, starts_at: toInput(event.starts_at),
    call_at: toInput(event.call_at), ends_at: toInput(event.ends_at), team_id: event.team_id || '',
  } : {
    type: 'meeting', title: '', description: '', is_online: false, venue_id: '', venue: '', lat: '', lng: '', radius_m: 150,
    starts_at: `${date}T18:00`, call_at: '', ends_at: '', team_id: isAdmin ? '' : teams[0]?.id || '',
  });
  const [paste, setPaste] = useState('');
  const [pic, setPic] = useState(null);
  const [extra, setExtra] = useState([]);
  const picUrl = event?.image_path ? supabase.storage.from('event-images').getPublicUrl(event.image_path).data.publicUrl : null;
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

  async function save(e) {
    e.preventDefault();
    setBusy(true); setMsg('');
    const row = {
      type: f.type, title: f.title.trim(), description: f.description.trim() || null, venue: f.venue.trim() || null,
      venue_id: f.venue_id || null, lat: f.lat === '' ? null : Number(f.lat), lng: f.lng === '' ? null : Number(f.lng),
      radius_m: Number(f.radius_m) || 150, team_id: f.team_id || null, is_online: !!f.is_online,
    };
    if (!generated) {
      row.starts_at = new Date(f.starts_at).toISOString();
      row.call_at = f.call_at ? new Date(f.call_at).toISOString() : null;
      row.ends_at = f.ends_at ? new Date(f.ends_at).toISOString() : null;
      if (row.call_at && row.call_at > row.starts_at) { setBusy(false); return setMsg('Set the call time at or before the start time.'); }
    }
    if ((row.lat === null) !== (row.lng === null)) { setBusy(false); return setMsg('Set both latitude and longitude, or neither.'); }
    try {
      if (typeof pic === 'function') {
        const blob = await pic();
        const path = `${profile.id}/${crypto.randomUUID()}.jpg`;
        const up = await supabase.storage.from('event-images').upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000' });
        if (up.error) throw up.error;
        if (event?.image_path) supabase.storage.from('event-images').remove([event.image_path]);
        row.image_path = path;
      } else if (pic === 'remove') {
        if (event?.image_path) supabase.storage.from('event-images').remove([event.image_path]);
        row.image_path = null;
      }
    } catch (err) { setBusy(false); return setMsg(err.message === 'image' ? 'That picture could not be read.' : friendly(err)); }
    let error;
    if (event) ({ error } = await supabase.from('events').update(row).eq('id', event.id));
    else {
      // extra dates become separate linked events with the same time of day, so each date can have its own roster and attendance
      const dates = [...new Set(extra.filter(Boolean))].sort();
      const base = new Date(row.starts_at);
      const series_id = dates.length ? crypto.randomUUID() : null;
      const rows = [{ ...row, created_by: profile.id, series_id }];
      for (const d of dates) {
        const [y, m, dd] = d.split('-').map(Number);
        const start = new Date(base); start.setFullYear(y, m - 1, dd);
        const shift = start - base;
        rows.push({ ...row, created_by: profile.id, series_id, starts_at: start.toISOString(),
          call_at: row.call_at ? new Date(new Date(row.call_at).getTime() + shift).toISOString() : null,
          ends_at: row.ends_at ? new Date(new Date(row.ends_at).getTime() + shift).toISOString() : null });
      }
      ({ error } = await supabase.from('events').insert(rows));
    }
    setBusy(false);
    if (error) return setMsg(friendly(error));
    onSaved();
  }

  return (
    <Sheet open onClose={onClose} title={event ? 'Edit event' : 'New event'}
      footer={<><button form="event-form" className="btn" disabled={busy}>{busy ? 'Saving...' : 'Save'}</button></>}>
      <form id="event-form" className="stack" onSubmit={save}>
        {generated && <p className="note">This is a weekly event. Edits here change this week only. Service times are set in Venues and weekly events.</p>}
        <ImageCropper existingUrl={picUrl} onChange={(v) => setPic(() => v)} />
        <label>Title<input value={f.title} maxLength={140} onChange={set('title')} required /></label>
        <label>Type<select value={f.type} onChange={set('type')}>{Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        {!generated && (
          <>
            <label>Starts<input type="datetime-local" value={f.starts_at} onChange={set('starts_at')} required /></label>
            <label>Call time (optional)<input type="datetime-local" value={f.call_at} max={f.starts_at} onChange={set('call_at')} /></label>
            <label>Ends (optional)<input type="datetime-local" value={f.ends_at} min={f.starts_at} onChange={set('ends_at')} /></label>
          </>
        )}
        {!event && !generated && (
          <div className="stack">
            {extra.map((d, i) => (
              <div className="date-chip" key={i}>
                <input type="date" aria-label={`Extra date ${i + 1}`} value={d} onChange={(e) => setExtra(extra.map((x, j) => (j === i ? e.target.value : x)))} />
                <button type="button" className="icon-btn" aria-label="Remove date" onClick={() => setExtra(extra.filter((_, j) => j !== i))}>×</button>
              </div>
            ))}
            <button type="button" className="btn sm ghost" onClick={() => setExtra([...extra, ''])}>+ Add another date</button>
            {extra.length > 0 && <p className="hint">Same time on each date, for example the 20th, 22nd and 23rd. Each date is its own event.</p>}
          </div>
        )}
        <label className="check"><input type="checkbox" checked={!!f.is_online} onChange={(e) => setF({ ...f, is_online: e.target.checked })} /> Online meeting (members check in from anywhere, no location needed)</label>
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
              <button type="button" className="btn sm ghost" onClick={applyPaste} disabled={!paste.trim()}>Use these</button>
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
