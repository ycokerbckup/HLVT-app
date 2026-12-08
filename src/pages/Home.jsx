import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useAuth, ROLE_LABEL } from '../auth';
import { supabase } from '../supabase';
import { friendly } from '../errors';
import PageHead from '../components/PageHead';
import { IconChevron } from '../components/icons';
import { fmtStamp, fmtDay, duty } from '../calendar/lib';
import CheckIn from '../calendar/CheckIn';
import { AdminDashboard, LeadDashboard } from '../components/Dashboards';

const svc = (nos) => (nos?.length ? `Service${nos.length > 1 ? 's' : ''} ${nos.join(' & ')}` : '');
const hour = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };

export default function Home() {
  const { profile, isAdmin } = useAuth();
  const [items, setItems] = useState([]);
  const [next, setNext] = useState(null);
  const [duties, setDuties] = useState([]);
  const [covers, setCovers] = useState([]);
  const [recs, setRecs] = useState({});
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    const now = new Date().toISOString();
    const back = new Date(Date.now() - 12 * 3600e3).toISOString();
    const [n, e, d, c, at] = await Promise.all([
      supabase.from('notifications').select('id,title,body,link,created_at,read_at').order('created_at', { ascending: false }).limit(10),
      supabase.from('events').select('id,title,starts_at,venue,sessions').gte('starts_at', now).order('starts_at').limit(1),
      supabase.from('roster_assignments').select('id,session_nos,position,event:event_id!inner(id,title,starts_at,ends_at,venue,lat,sessions)').eq('profile_id', profile.id).gte('event.starts_at', back),
      supabase.from('cover_requests').select('id,note,requested_by,requester:requested_by(full_name),a:assignment_id!inner(session_nos,position,event:event_id!inner(id,title,starts_at))').eq('status', 'open').gte('a.event.starts_at', now),
      supabase.from('attendance').select('event_id,status,checked_in_at,minutes_late,method').eq('profile_id', profile.id).gte('created_at', back),
    ]);
    if (n.error) setMsg(friendly(n.error)); else setMsg('');
    setItems(n.data || []);
    setNext(e.data?.[0] || null);
    setDuties((d.data || []).sort((x, y) => x.event.starts_at.localeCompare(y.event.starts_at)).slice(0, 6));
    setRecs(Object.fromEntries((at.data || []).map((x) => [x.event_id, x])));
    setCovers((c.data || []).filter((x) => x.requested_by !== profile.id).sort((x, y) => x.a.event.starts_at.localeCompare(y.a.event.starts_at)));
    setLoaded(true);
  }, [profile.id]);
  useEffect(() => { load(); }, [load]);

  async function markAll() {
    const { error } = await supabase.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null);
    if (error) return setMsg(friendly(error));
    load();
  }
  async function takeOver(id) {
    setBusy(true);
    const { error } = await supabase.rpc('accept_cover', { p_request: id });
    setBusy(false);
    if (error) setMsg(friendly(error)); else setMsg('');
    load();
  }
  const unread = items.filter((i) => !i.read_at).length;
  const mine = next && duties.find((d) => d.event.id === next.id);
  const clock = new Date();
  const live = duties.find((d) => { const w = duty(d.event, d.session_nos); return clock >= w.opens && clock <= w.closes; });
  const upcoming = duties.filter((d) => new Date(d.event.starts_at) > clock).slice(0, 4);

  return (
    <section className="stack-lg">
      <PageHead eyebrow={`${ROLE_LABEL[profile.role]} · ${hour()}`} title={profile.full_name.split(' ')[0] || 'Welcome'} />
      {msg && <p className="msg" role="alert">{msg}</p>}
      {isAdmin ? <AdminDashboard /> : <LeadDashboard />}

      {!loaded && <div className="skeleton" style={{ height: 150 }} />}
      {next && (
        <Link to="/calendar" className="hero">
          <p className="label">Next up</p>
          <strong>{next.title}</strong>
          <p className="hint">{fmtDay(next.starts_at)}{next.venue ? ` · ${next.venue}` : ''}</p>
          <div className="hero-foot">
            {mine ? <span className="tag-glass">You are serving{mine.session_nos.length ? ` · ${svc(mine.session_nos)}` : ''}</span> : <span>View details</span>}
            <IconChevron />
          </div>
        </Link>
      )}

      {live && (
        <div className="stack">
          <div className="section-title"><h2>{live.event.title}</h2><span className="hint">{live.session_nos.length ? `Service${live.session_nos.length > 1 ? 's' : ''} ${live.session_nos.join(' & ')}` : 'Today'}</span></div>
          <CheckIn event={live.event} nos={live.session_nos} record={recs[live.event.id]} onDone={load} />
        </div>
      )}

      {covers.length > 0 && (
        <div className="stack">
          <div className="section-title"><h2>Cover needed</h2><span className="hint">{covers.length} open</span></div>
          <div className="group">
            {covers.map((c) => (
              <div className="item static pad" key={c.id}>
                <span className="item-main">
                  <strong>{c.a.event.title}</strong>
                  <span className="hint">{fmtDay(c.a.event.starts_at)}{c.a.session_nos.length ? ` · ${svc(c.a.session_nos)}` : ''}{c.a.position ? ` · ${c.a.position}` : ''}</span>
                  <span className="hint">{c.requester?.full_name}{c.note ? ` · ${c.note}` : ''}</span>
                </span>
                <button className="btn sm" disabled={busy} onClick={() => takeOver(c.id)}>Take over</button>
              </div>
            ))}
          </div>
        </div>
      )}

      {upcoming.length > 0 && (
        <div className="stack">
          <div className="section-title"><h2>Your upcoming duties</h2></div>
          <div className="group">
            {upcoming.map((d) => (
              <Link className="item pad" to="/calendar" key={d.id}>
                <span className="item-main">
                  <strong>{d.event.title}</strong>
                  <span className="hint">{fmtDay(d.event.starts_at)}{d.session_nos.length ? ` · ${svc(d.session_nos)}` : ''}{d.position ? ` · ${d.position}` : ''}</span>
                </span>
                <IconChevron />
              </Link>
            ))}
          </div>
        </div>
      )}

      <div className="stack">
        <div className="section-title">
          <h2>Notifications{unread ? ` · ${unread} new` : ''}</h2>
          {unread > 0 && <button className="link-btn" onClick={markAll}>Mark all read</button>}
        </div>
        {loaded && items.length === 0 && <p className="empty">You are all caught up.</p>}
        {items.length > 0 && (
          <div className="group">
            {items.map((n) => {
              const inner = (
                <>
                  <span className="item-main">
                    <strong>{!n.read_at && <i className="unread" aria-label="Unread" />}{n.title}</strong>
                    {n.body && <span className="hint">{n.body}</span>}
                    <span className="hint">{fmtStamp(n.created_at)}</span>
                  </span>
                  {n.link && <IconChevron />}
                </>
              );
              return n.link ? <Link className="item pad" to={n.link} key={n.id} onClick={() => { if (!n.read_at) supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', n.id).then(() => {}); }}>{inner}</Link> : <div className="item static pad" key={n.id}>{inner}</div>;
            })}
          </div>
        )}
      </div>
    </section>
  );
}
