import { useState } from 'react';
import { useAuth } from '../auth';
import { supabase } from '../supabase';
import { friendly } from '../errors';
import { MONTHS } from '../components/ProfileEditor';

const today = () => new Date().toISOString().slice(0, 10);

// Shown once to every active member before they enter the app, right after approval.
export default function Details() {
  const { profile, refresh, signOut } = useAuth();
  const [joined, setJoined] = useState(profile.joined_at ? profile.joined_at.slice(0, 10) : '');
  const [month, setMonth] = useState(profile.birth_month || '');
  const [day, setDay] = useState(profile.birth_day || '');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const ok = joined && month && day;

  async function save(e) {
    e.preventDefault();
    setBusy(true); setMsg('');
    const { error } = await supabase.rpc('complete_my_details', { p_joined: joined, p_month: Number(month), p_day: Number(day) });
    setBusy(false);
    if (error) return setMsg(friendly(error));
    refresh();
  }
  return (
    <div className="shell">
      <main className="page" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', minHeight: '100dvh' }}>
        <form className="stack-lg" onSubmit={save}>
          <div className="stack">
            <p className="label">Welcome, {(profile.full_name || '').split(' ')[0] || 'friend'}</p>
            <h1>A few details</h1>
            <p className="hint">You have been approved. Two quick answers help us count your dues and celebrate you on the right days. You will only be asked once.</p>
          </div>
          <div className="stack">
            <label>When did you join the department?<input type="date" value={joined} max={today()} min="2000-01-01" onChange={(e) => setJoined(e.target.value)} required /></label>
            <p className="hint">A rough date is fine. The HOD can correct it.</p>
          </div>
          <div className="stack">
            <p className="label">Your birthday</p>
            <div className="bday-row">
              <select aria-label="Birth month" value={month} onChange={(e) => setMonth(e.target.value)} required><option value="">Month</option>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select>
              <select aria-label="Birth day" value={day} onChange={(e) => setDay(e.target.value)} required><option value="">Day</option>{Array.from({ length: 31 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{d}</option>)}</select>
            </div>
            <p className="hint">No year is stored. Your team is reminded on the day.</p>
          </div>
          {msg && <p className="msg" role="alert">{msg}</p>}
          <div className="stack">
            <button className="btn" disabled={busy || !ok}>{busy ? 'Saving...' : 'Continue'}</button>
            <button type="button" className="link-btn" onClick={signOut}>Sign out</button>
          </div>
        </form>
      </main>
    </div>
  );
}
