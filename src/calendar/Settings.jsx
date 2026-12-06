import { useEffect, useState, useCallback } from 'react';
import { supabase } from '../supabase';
import { friendly } from '../errors';
import Sheet from '../components/Sheet';
import { IconChevron, IconTrash } from '../components/icons';
import { TYPES, DAYS, parseCoords } from './lib';

const newSession = (n) => ({ label: `Service ${n}`, start: '09:00', minutes: '', call: 60 });

export default function Settings({ venues, teams, reloadVenues, onClose }) {
  const [tab, setTab] = useState('weekly');
  const [templates, setTemplates] = useState([]);
  const [tf, setTf] = useState(null);
  const [vf, setVf] = useState({ name: '', paste: '', radius_m: 150 });
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const loadT = useCallback(async () => {
    const { data } = await supabase.from('event_templates').select('*').order('weekday');
    setTemplates(data || []);
  }, []);
  useEffect(() => { loadT(); }, [loadT]);

  const ses = (t) => t.sessions.map((s) => `${s.start}`).join(', ');

  async function saveTemplate(e) {
    e.preventDefault();
    setBusy(true);
    const row = {
      title: tf.title.trim(), type: tf.type, weekday: Number(tf.weekday), venue_id: tf.venue_id || null, team_id: tf.team_id || null,
      active: tf.active,
      sessions: tf.sessions.map((s) => ({ label: s.label.trim() || 'Service', start: s.start, minutes: s.minutes === '' ? null : Number(s.minutes), call: Number(s.call) || 0 })),
    };
    const { error } = tf.id ? await supabase.from('event_templates').update(row).eq('id', tf.id) : await supabase.from('event_templates').insert(row);
    setBusy(false);
    if (error) return setMsg(friendly(error));
    setMsg(''); setTf(null); loadT();
  }
  async function toggle(t) {
    const { error } = await supabase.from('event_templates').update({ active: !t.active }).eq('id', t.id);
    if (error) return setMsg(friendly(error));
    loadT();
    return true;
  }
  async function removeT(t) {
    if (!window.confirm(`Delete the weekly "${t.title}"? No new weeks will be made. Events already created stay.`)) return;
    const { error } = await supabase.from('event_templates').delete().eq('id', t.id);
    if (error) return setMsg(friendly(error));
    loadT();
    return true;
  }
  async function addVenue(e) {
    e.preventDefault();
    const c = parseCoords(vf.paste);
    if (!c) return setMsg('Could not read the coordinates. Paste 6.4474, 3.4723 or a full Google Maps link.');
    const { error } = await supabase.from('venues').insert({ name: vf.name.trim(), lat: Number(c.lat), lng: Number(c.lng), radius_m: Number(vf.radius_m) || 150 });
    if (error) return setMsg(/duplicate|unique/i.test(error.message) ? 'A venue with that name already exists.' : friendly(error));
    setMsg(''); setVf({ name: '', paste: '', radius_m: 150 }); reloadVenues();
  }
  async function removeV(v) {
    if (!window.confirm(`Delete venue "${v.name}"? Existing events keep their location.`)) return;
    const { error } = await supabase.from('venues').delete().eq('id', v.id);
    if (error) return setMsg(friendly(error));
    reloadVenues();
  }
  const setS = (i, k, val) => setTf({ ...tf, sessions: tf.sessions.map((s, j) => (j === i ? { ...s, [k]: val } : s)) });

  return (
    <Sheet open onClose={onClose} title="Settings">
      <div className="tabs">
        <button className={tab === 'weekly' ? 'tab on' : 'tab'} onClick={() => { setTab('weekly'); setMsg(''); }}>Weekly events</button>
        <button className={tab === 'venues' ? 'tab on' : 'tab'} onClick={() => { setTab('venues'); setMsg(''); }}>Venues</button>
      </div>

      {tab === 'weekly' && !tf && (
        <div className="stack">
          <p className="hint">Made automatically 8 weeks ahead, in Lagos time. Edits here update all upcoming weeks.</p>
          {templates.length === 0 && <p className="hint">No weekly events yet.</p>}
          {templates.length > 0 && (
            <div className="group">
              {templates.map((t) => (
                <button className="item pad" key={t.id} onClick={() => setTf({ ...t, venue_id: t.venue_id || '', team_id: t.team_id || '', sessions: t.sessions.map((s) => ({ ...s, minutes: s.minutes ?? '' })) })}>
                  <span className="item-main">
                    <strong>{t.title}{!t.active && ' (paused)'}</strong>
                    <span className="hint">{DAYS[t.weekday]} · {t.sessions.length > 1 ? `${t.sessions.length} services` : '1 service'} ({ses(t)}) · {venues.find((v) => v.id === t.venue_id)?.name || 'No venue yet'}</span>
                  </span>
                  <IconChevron />
                </button>
              ))}
            </div>
          )}
          <button className="btn" onClick={() => setTf({ title: '', type: 'service', weekday: 0, venue_id: '', team_id: '', active: true, sessions: [newSession(1)] })}>Add weekly event</button>
        </div>
      )}

      {tab === 'weekly' && tf && (
        <form className="stack" onSubmit={saveTemplate}>
          <label>Title<input value={tf.title} maxLength={140} onChange={(e) => setTf({ ...tf, title: e.target.value })} required /></label>
          <label>Day<select value={tf.weekday} onChange={(e) => setTf({ ...tf, weekday: e.target.value })}>{DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</select></label>
          <label>Type<select value={tf.type} onChange={(e) => setTf({ ...tf, type: e.target.value })}>{Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <p className="label">Services that day</p>
          <p className="hint">Times are used for rosters and attendance, not shown on the calendar.</p>
          {tf.sessions.map((s, i) => (
            <div className="card stack" key={i}>
              <label>Name<input value={s.label} maxLength={60} onChange={(e) => setS(i, 'label', e.target.value)} required /></label>
              <div className="two">
                <label>Starts<input type="time" value={s.start} onChange={(e) => setS(i, 'start', e.target.value)} required /></label>
                <label>Length (min)<input type="number" inputMode="numeric" min={15} max={1440} value={s.minutes} onChange={(e) => setS(i, 'minutes', e.target.value)} placeholder="Optional" /></label>
              </div>
              <label>Call time (min before)<input type="number" inputMode="numeric" min={0} max={720} value={s.call} onChange={(e) => setS(i, 'call', e.target.value)} /></label>
              {tf.sessions.length > 1 && <button type="button" className="link-btn danger" onClick={() => setTf({ ...tf, sessions: tf.sessions.filter((_, j) => j !== i) })}>Remove this service</button>}
            </div>
          ))}
          {tf.sessions.length < 8 && <button type="button" className="link-btn" onClick={() => setTf({ ...tf, sessions: [...tf.sessions, newSession(tf.sessions.length + 1)] })}>Add a service</button>}
          <label>Venue<select value={tf.venue_id} onChange={(e) => setTf({ ...tf, venue_id: e.target.value })}><option value="">No venue yet</option>{venues.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></label>
          <label>Who is it for<select value={tf.team_id} onChange={(e) => setTf({ ...tf, team_id: e.target.value })}><option value="">Everyone</option>{teams.map((t) => <option key={t.id} value={t.id}>{t.name} only</option>)}</select></label>
          {msg && <p className="msg" role="alert">{msg}</p>}
          <div className="row-actions">
            <button className="btn" disabled={busy}>{busy ? 'Saving...' : 'Save'}</button>
            <button type="button" className="link-btn" onClick={() => { setTf(null); setMsg(''); }}>Cancel</button>
          </div>
          {tf.id && (
            <div className="row-actions">
              <button type="button" className="link-btn" onClick={() => toggle(tf).then((ok) => ok && setTf(null))}>{tf.active ? 'Pause this weekly event' : 'Resume this weekly event'}</button>
              <button type="button" className="link-btn danger" onClick={() => removeT(tf).then((ok) => ok && setTf(null))}>Delete</button>
            </div>
          )}
        </form>
      )}

      {tab === 'venues' && (
        <div className="stack">
          {venues.length === 0 && <p className="empty">No venues yet. Add the first one below.</p>}
          {venues.length > 0 && (
            <div className="group">
              {venues.map((v) => (
                <div className="item static" key={v.id}>
                  <span className="item-main"><strong>{v.name}</strong><span className="hint">{v.lat.toFixed(4)}, {v.lng.toFixed(4)} · {v.radius_m} m check-in</span></span>
                  <button className="icon-btn danger" aria-label={`Delete ${v.name}`} onClick={() => removeV(v)}><IconTrash /></button>
                </div>
              ))}
            </div>
          )}
          <form className="card stack" onSubmit={addVenue}>
            <p className="label">Add a venue</p>
            <label>Name<input value={vf.name} maxLength={120} onChange={(e) => setVf({ ...vf, name: e.target.value })} required /></label>
            <label>Coordinates or Google Maps link<input value={vf.paste} onChange={(e) => setVf({ ...vf, paste: e.target.value })} placeholder="6.4474, 3.4723" required /></label>
            <label>Check-in distance (metres)<input type="number" inputMode="numeric" min={20} max={2000} value={vf.radius_m} onChange={(e) => setVf({ ...vf, radius_m: e.target.value })} /></label>
            {msg && <p className="msg" role="alert">{msg}</p>}
            <button className="btn">Save venue</button>
          </form>
        </div>
      )}
      {tab === 'weekly' && !tf && msg && <p className="msg" role="alert">{msg}</p>}
    </Sheet>
  );
}
