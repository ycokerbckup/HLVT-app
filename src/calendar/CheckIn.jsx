import { useEffect, useState } from 'react';
import { supabase } from '../supabase';
import { friendly } from '../errors';
import { duty, fmtTime } from './lib';
import { IconCheck, IconPin } from '../components/icons';

const LABEL = { on_time: 'On time', late: 'Late', excused: 'Excused', absent: 'Absent' };

export function statusText(r) {
  if (!r) return '';
  if (r.status === 'late' && r.minutes_late) return `Late by ${r.minutes_late} min`;
  return LABEL[r.status];
}

// One person's check-in for one event. The server checks the clock and the distance; this only asks the phone for a position.
export default function CheckIn({ event, nos, record, onDone }) {
  const [now, setNow] = useState(() => new Date());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 30000); return () => clearInterval(t); }, []);
  const w = duty(event, nos);

  function go() {
    if (!navigator.geolocation) return setMsg('This phone cannot share its location. Ask a lead to mark you.');
    setBusy(true);
    setMsg('');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { error } = await supabase.rpc('check_in', { p_event: event.id, p_lat: pos.coords.latitude, p_lng: pos.coords.longitude, p_accuracy: pos.coords.accuracy });
        setBusy(false);
        if (error) return setMsg(friendly(error));
        onDone?.();
      },
      (err) => {
        setBusy(false);
        setMsg(err.code === 1 ? 'Location is blocked. Allow it for this app in your phone settings, then try again.' : 'Could not get your location. Move to open air and try again.');
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    );
  }

  if (record) {
    return (
      <div className="card row">
        <span className="item-main">
          <strong>{record.status === 'on_time' || record.status === 'late' ? 'You are checked in' : 'Marked by a lead'}</strong>
          <span className="hint">{record.checked_in_at ? `${fmtTime(record.checked_in_at)} · ` : ''}{statusText(record)}</span>
        </span>
        <span className="initials me" aria-hidden="true"><IconCheck /></span>
      </div>
    );
  }
  if (!event.lat && event.lat !== 0) return <p className="hint">Check-in is off until an admin sets this event's venue.</p>;
  if (now < w.opens) return <p className="hint">Check-in opens at {fmtTime(w.opens.toISOString())}. Call time is {fmtTime(w.call.toISOString())}.</p>;
  if (now > w.closes) return <p className="hint">Check-in has closed and you were not marked. A lead can fix this.</p>;
  return (
    <div className="card stack">
      <div>
        <strong>Call time {fmtTime(w.call.toISOString())}</strong>
        <p className="hint">Tap when you arrive. We check you are at the venue.</p>
      </div>
      <button className="btn" disabled={busy} onClick={go}><IconPin />{busy ? 'Finding you...' : "I'm here"}</button>
      {msg && <p className="msg" role="alert">{msg}</p>}
    </div>
  );
}
