import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { supabase } from '../supabase';
import Sheet from './Sheet';
import { IconBell, IconChevron } from './icons';
import { fmtStamp } from '../calendar/lib';

export default function NotificationBell() {
  const { pathname } = useLocation();
  const [items, setItems] = useState([]);
  const [open, setOpen] = useState(false);
  const load = useCallback(async () => {
    const { data } = await supabase.from('notifications').select('id,title,body,link,created_at,read_at').order('created_at', { ascending: false }).limit(30);
    setItems(data || []);
  }, []);
  useEffect(() => { load(); const t = setTimeout(load, 900); return () => clearTimeout(t); }, [load, pathname]);
  useEffect(() => { const t = setInterval(load, 45000); return () => clearInterval(t); }, [load]);
  const unread = items.filter((i) => !i.read_at).length;
  const readOne = (n) => { if (!n.read_at) supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', n.id).then(load); setOpen(false); };
  async function markAll() {
    await supabase.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null);
    load();
  }
  return (
    <>
      <button className="icon-btn bell" aria-label={unread ? `Notifications, ${unread} new` : 'Notifications'} data-tour="bell" onClick={() => setOpen(true)}>
        <IconBell />{unread > 0 && <i className="count">{unread > 9 ? '9+' : unread}</i>}
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Notifications"
        footer={unread > 0 ? <button className="btn ghost" onClick={markAll}>Mark all as read</button> : null}>
        {items.length === 0 ? <p className="empty">You are all caught up.</p> : (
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
              return n.link ? <Link className="item pad" to={n.link} key={n.id} onClick={() => readOne(n)}>{inner}</Link> : <button className="item pad" key={n.id} onClick={() => readOne(n)}>{inner}</button>;
            })}
          </div>
        )}
      </Sheet>
    </>
  );
}
