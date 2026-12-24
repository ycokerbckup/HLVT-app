import { useEffect, useState } from 'react';
import Sheet from './Sheet';
import Avatar from './Avatar';
import { supabase } from '../supabase';
import { friendly } from '../errors';

const LABEL = { on_time: 'On time', late: 'Late', excused: 'Excused', absent: 'Absent', no_record: 'No record', upcoming: 'Upcoming' };
const DOT = { on_time: 'ok', late: 'warn', excused: 'mute', absent: 'bad', no_record: 'mute' };
const day = (d) => new Date(d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

// Short performance summary and recent attendance for one person. `person` = { id, name, avatar_path }.
export default function MemberCard({ person, onClose, canPardon }) {
  const [sum, setSum] = useState(null);
  const [hist, setHist] = useState([]);
  const [msg, setMsg] = useState('');
  const load = async () => {
    const [s, h] = await Promise.all([
      supabase.rpc('member_summary', { p_profile: person.id }),
      supabase.rpc('attendance_history', { p_profile: person.id, p_limit: 20 }),
    ]);
    if (s.error || h.error) return setMsg(friendly(s.error || h.error));
    setMsg(''); setSum(s.data); setHist(h.data || []);
  };
  useEffect(() => { setSum(null); setHist([]); if (person) load(); }, [person?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const pardon = async (eventId) => {
    const { error } = await supabase.rpc('pardon_absence', { p_event: eventId, p_profile: person.id });
    if (error) setMsg(friendly(error)); else load();
  };
  return (
    <Sheet open={!!person} onClose={onClose} title={person?.name || 'Member'}>
      {person && (
        <div className="stack">
          <div className="row-actions" style={{ alignItems: 'center' }}>
            <Avatar id={person.id} name={person.name} path={person.avatar_path} />
            <span className="hint">{sum ? (sum.served ? `Served at ${sum.served} event${sum.served > 1 ? 's' : ''}` : 'No events served yet') : 'Loading...'}</span>
          </div>
          {sum && sum.served > 0 && (
            <>
              <div className="stat-grid">
                <div className="stat"><p className="label">On time</p><strong>{sum.on_time_pct == null ? '-' : `${sum.on_time_pct}%`}</strong></div>
                <div className="stat"><p className="label">Late</p><strong>{sum.late}</strong>{sum.late > 0 && <span className="hint">avg {sum.avg_minutes_late} min</span>}</div>
                <div className="stat"><p className="label">Absent</p><strong>{sum.absent}</strong>{sum.excused > 0 && <span className="hint">{sum.excused} excused</span>}</div>
                <div className="stat"><p className="label">On-time run</p><strong>{sum.on_time_streak}</strong></div>
              </div>
              <div className="dots" aria-label="Last five events">
                {(sum.last_five || []).map((s, i) => <span key={i} className={`dot ${DOT[s] || 'mute'}`} title={LABEL[s]} />)}
              </div>
            </>
          )}
          {hist.length > 0 && (
            <div className="group">
              {hist.map((h) => (
                <div className="item static pad wrapact" key={h.event_id}>
                  <span className="item-main"><strong>{h.title}</strong><span className="hint">{day(h.starts_at)}{h.minutes_late > 0 ? ` · ${h.minutes_late} min late` : ''}{h.note ? ` · ${h.note}` : ''}</span></span>
                  <span className="item-actions">
                    <span className={`badge ${h.status === 'absent' ? 'bad' : ''}`}>{LABEL[h.status] || h.status}</span>
                    {canPardon && h.status === 'absent' && <button className="link-btn" onClick={() => pardon(h.event_id)}>Pardon</button>}
                  </span>
                </div>
              ))}
            </div>
          )}
          {sum && !hist.length && <p className="hint">No attendance history yet.</p>}
          {msg && <p className="msg" role="alert">{msg}</p>}
        </div>
      )}
    </Sheet>
  );
}
