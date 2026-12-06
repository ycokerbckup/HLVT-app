import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useAuth, ROLE_LABEL } from '../auth';
import { supabase } from '../supabase';
import { friendly } from '../errors';
import PageHead from '../components/PageHead';
import { fmtStamp, fmtDay } from '../calendar/lib';

export default function Home() {
  const { profile } = useAuth();
  const [items, setItems] = useState([]);
  const [next, setNext] = useState(null);
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    const [n, e] = await Promise.all([
      supabase.from('notifications').select('id,title,body,link,created_at,read_at').order('created_at', { ascending: false }).limit(10),
      supabase.from('events').select('id,title,starts_at,venue,sessions').gte('starts_at', new Date().toISOString()).order('starts_at').limit(1),
    ]);
    if (n.error) return setMsg(friendly(n.error));
    setItems(n.data);
    setNext(e.data?.[0] || null);
  }, []);
  useEffect(() => { load(); }, [load]);

  async function markAll() {
    const { error } = await supabase.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null);
    if (error) return setMsg(friendly(error));
    load();
  }
  const unread = items.filter((i) => !i.read_at).length;

  return (
    <section className="stack-lg">
      <PageHead eyebrow={ROLE_LABEL[profile.role]} title={`Hello, ${profile.full_name.split(' ')[0] || 'there'}`} />

      {next && (
        <Link to="/calendar" className="card next">
          <p className="label">Next up</p>
          <strong>{next.title}</strong>
          <p className="hint">{fmtDay(next.starts_at)}{next.venue ? ` · ${next.venue}` : ''}</p>
        </Link>
      )}

      <div className="card stack">
        <div className="between">
          <h2>Notifications{unread ? ` (${unread})` : ''}</h2>
          {unread > 0 && <button className="btn sm ghost" onClick={markAll}>Mark all read</button>}
        </div>
        {msg && <p className="msg" role="alert">{msg}</p>}
        {items.length === 0 && <p className="hint">Nothing yet.</p>}
        <div className="list">
          {items.map((n) => (
            <div className="list-row" key={n.id}>
              <div className="grow">
                <strong>{n.read_at ? '' : <i className="unread" aria-label="Unread" />}{n.title}</strong>
                {n.body && <p className="hint">{n.body}</p>}
                <p className="hint">{fmtStamp(n.created_at)}</p>
              </div>
              {n.link && <Link className="btn sm ghost" to={n.link}>Open</Link>}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
