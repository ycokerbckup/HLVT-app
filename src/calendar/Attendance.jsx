import { useEffect, useState, useCallback } from 'react';
import Avatar from '../components/Avatar';
import { supabase } from '../supabase';
import { friendly } from '../errors';
import MemberCard from '../components/MemberCard';
import CheckIn, { statusText } from './CheckIn';
import { fmtTime } from './lib';


export default function Attendance({ event, canManage, meId }) {
  const [roster, setRoster] = useState(null);
  const [recs, setRecs] = useState({});
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    const [r, a] = await Promise.all([
      supabase.from('roster_assignments').select('id,profile_id,session_nos,profile:profile_id(full_name,avatar_path)').eq('event_id', event.id),
      supabase.from('attendance').select('profile_id,status,checked_in_at,minutes_late,method').eq('event_id', event.id),
    ]);
    if (r.error || a.error) return setMsg(friendly(r.error || a.error));
    setMsg('');
    setRoster((r.data || []).sort((x, y) => (x.profile?.full_name || '').localeCompare(y.profile?.full_name || '')));
    setRecs(Object.fromEntries((a.data || []).map((x) => [x.profile_id, x])));
  }, [event.id]);
  useEffect(() => { load(); }, [load]);

  const [who, setWho] = useState(null);
  async function pardon(pid) {
    const { error } = await supabase.rpc('pardon_absence', { p_event: event.id, p_profile: pid });
    if (error) setMsg(friendly(error)); else load();
  }
  async function mark(profileId, status) {
    const { error } = await supabase.rpc('mark_attendance', { p_event: event.id, p_profile: profileId, p_status: status || null });
    if (error) setMsg(friendly(error)); else load();
  }

  const mine = (roster || []).find((r) => r.profile_id === meId);
  const startsSoon = Date.now() > new Date(event.starts_at).getTime() - 12 * 3600e3;
  if (!roster || roster.length === 0 || !startsSoon) return msg ? <p className="msg" role="alert">{msg}</p> : null;
  const present = roster.filter((r) => ['on_time', 'late'].includes(recs[r.profile_id]?.status)).length;

  return (
    <div className="stack">
      <div className="section-title">
        <p className="label">Attendance</p>
        {canManage && <span className="hint">{present} of {roster.length} here</span>}
      </div>
      {mine && <CheckIn event={event} nos={mine.session_nos} record={recs[meId]} onDone={load} />}
      {canManage && (
        <div className="group">
          {roster.map((r) => {
            const rec = recs[r.profile_id];
            return (
              <div className="item static pad" key={r.id}>
                <Avatar id={r.profile_id} name={r.profile?.full_name} path={r.profile?.avatar_path} />
                <span className="item-main">
                  <button type="button" className="name-btn" onClick={() => setWho({ id: r.profile_id, name: r.profile?.full_name, avatar_path: r.profile?.avatar_path })}><strong>{r.profile?.full_name}</strong></button>
                  <span className="hint">{rec ? `${rec.checked_in_at ? `${fmtTime(rec.checked_in_at)} · ` : ''}${statusText(rec)}${rec.method === 'manual' ? ' · marked by lead' : ''}` : 'Not checked in'}</span>
                </span>
                {rec?.status === 'absent' && <button className="link-btn" onClick={() => pardon(r.profile_id)}>Pardon</button>}
                <select className="role-select" aria-label={`Mark ${r.profile?.full_name}`} value={rec?.status || ''} onChange={(e) => mark(r.profile_id, e.target.value)}>
                  <option value="">Not marked</option>
                  <option value="on_time">On time</option>
                  <option value="late">Late</option>
                  <option value="excused">Excused</option>
                  <option value="absent">Absent</option>
                </select>
              </div>
            );
          })}
        </div>
      )}
      {msg && <p className="msg" role="alert">{msg}</p>}
      <MemberCard person={who} onClose={() => setWho(null)} />
    </div>
  );
}
