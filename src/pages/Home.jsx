import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useAuth, ROLE_LABEL } from '../auth';
import { supabase } from '../supabase';
import { friendly } from '../errors';

const fmt = (d) => new Date(d).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

export default function Home() {
  const { profile, signOut } = useAuth();
  const [items, setItems] = useState([]);
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('notifications').select('id,title,body,link,created_at,read_at')
      .order('created_at', { ascending: false }).limit(10);
    if (error) return setMsg(friendly(error));
    setItems(data);
  }, []);
  useEffect(() => { load(); }, [load]);

  async function markAll() {
    const { error } = await supabase.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null);
    if (error) return setMsg(friendly(error));
    load();
  }
  const unread = items.filter((i) => !i.read_at).length;

  return (
    <section>
      <p className="eyebrow">{ROLE_LABEL[profile.role]}</p>
      <h1 className="display">Hello, {profile.full_name.split(' ')[0] || 'there'}.</h1>
      <div className="card">
        <div className="row2" style={{ border: 0, padding: 0 }}>
          <h2>Notifications{unread ? ` (${unread} new)` : ''}</h2>
          {unread > 0 && <button className="btn sm ghost" onClick={markAll}>Mark all read</button>}
        </div>
        {msg && <p className="msg" role="alert">{msg}</p>}
        {items.length === 0 && <p className="hint">Nothing yet.</p>}
        {items.map((n) => (
          <div className="row2" key={n.id}>
            <div>
              <strong>{n.read_at ? '' : '● '}{n.title}</strong>
              {n.body && <div className="hint">{n.body}</div>}
              <div className="hint">{fmt(n.created_at)}</div>
            </div>
            {n.link && <Link className="btn sm ghost" to={n.link}>Open</Link>}
          </div>
        ))}
      </div>
      <button className="btn ghost" onClick={signOut}>Sign out</button>
    </section>
  );
}
