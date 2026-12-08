import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../supabase';
import { friendly } from '../errors';
import PageHead from '../components/PageHead';
import { fmtStamp } from '../calendar/lib';

// What a member on hold can still do: pay dues, read notifications, check in to online meetings.
export default function Held() {
  const [notes, setNotes] = useState([]);
  const [meets, setMeets] = useState([]);
  const [done, setDone] = useState({});
  const [msg, setMsg] = useState('');
  const load = useCallback(async () => {
    const since = new Date(Date.now() - 6 * 3600e3).toISOString();
    const [n, e, a] = await Promise.all([
      supabase.from('notifications').select('id,title,body,link,read_at,created_at').order('created_at', { ascending: false }).limit(20),
      supabase.from('events').select('id,title,starts_at,ends_at').eq('is_online', true).gte('starts_at', since).order('starts_at').limit(10),
      supabase.from('attendance').select('event_id,status'),
    ]);
    if (n.error || e.error) return setMsg(friendly(n.error || e.error));
    setNotes(n.data || []); setMeets(e.data || []); setDone(Object.fromEntries((a.data || []).map((x) => [x.event_id, x.status])));
  }, []);
  useEffect(() => { load(); }, [load]);
  async function checkIn(id) {
    setMsg('');
    const { error } = await supabase.rpc('check_in_online', { p_event: id });
    if (error) return setMsg(friendly(error));
    load();
  }
  return (
    <section className="stack-lg">
      <PageHead eyebrow="On hold" title="Your account" />
      <p className="hint">Your access is paused. You can still pay dues, read notifications and join online meetings.</p>
      {msg && <p className="msg" role="alert">{msg}</p>}
      <Link className="btn" to="/wallet">Pay dues</Link>
      <div className="stack">
        <div className="section-title"><p className="label">Online meetings</p></div>
        <div className="group">
          {meets.map((m) => (
            <div key={m.id} className="item pad">
              <span className="item-main"><strong>{m.title}</strong><span className="hint">{fmtStamp(m.starts_at)}</span></span>
              {done[m.id] ? <span className="badge soft">Checked in</span> : <button className="btn sm" onClick={() => checkIn(m.id)}>Check in</button>}
            </div>
          ))}
          {!meets.length && <p className="hint pad">No online meetings right now.</p>}
        </div>
      </div>
      <div className="stack">
        <div className="section-title"><p className="label">Notifications</p></div>
        <div className="group">
          {notes.map((n) => <div key={n.id} className="item static pad"><span className="item-main"><strong>{n.title}</strong>{n.body && <span className="hint">{n.body}</span>}</span></div>)}
          {!notes.length && <p className="hint pad">Nothing yet.</p>}
        </div>
      </div>
    </section>
  );
}
