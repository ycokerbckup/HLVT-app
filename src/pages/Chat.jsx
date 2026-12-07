import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth';
import { supabase } from '../supabase';
import { friendly } from '../errors';
import PageHead from '../components/PageHead';
import Sheet from '../components/Sheet';
import { IconChevron, IconPlus } from '../components/icons';

const SECTIONS = [['department', 'Everyone'], ['team', 'Teams'], ['custom', 'Groups']];

export default function Chat() {
  const { isAdmin } = useAuth();
  const [channels, setChannels] = useState(null);
  const [unread, setUnread] = useState({});
  const [msg, setMsg] = useState('');
  const [form, setForm] = useState(null);
  const [people, setPeople] = useState([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [c, u] = await Promise.all([
      supabase.from('channels').select('id,name,kind').eq('archived', false).order('name'),
      supabase.rpc('chat_unread'),
    ]);
    if (c.error) return setMsg(friendly(c.error));
    setMsg('');
    setChannels(c.data || []);
    setUnread(Object.fromEntries((u.data || []).map((x) => [x.channel_id, Number(x.unread)])));
  }, []);
  useEffect(() => { load(); }, [load]);

  async function openForm() {
    const { data } = await supabase.from('profiles').select('id,full_name').eq('status', 'active').order('full_name');
    setPeople(data || []);
    setForm({ name: '', members: [] });
  }
  async function create(e) {
    e.preventDefault();
    setBusy(true);
    setMsg('');
    const { data, error } = await supabase.from('channels').insert({ name: form.name.trim(), kind: 'custom' }).select('id').single();
    if (error) { setBusy(false); return setMsg(friendly(error)); }
    if (form.members.length) {
      const { error: e2 } = await supabase.from('channel_members').insert(form.members.map((profile_id) => ({ channel_id: data.id, profile_id })));
      if (e2) { setBusy(false); return setMsg(friendly(e2)); }
    }
    setBusy(false);
    setForm(null);
    load();
  }
  const toggle = (id) => setForm({ ...form, members: form.members.includes(id) ? form.members.filter((x) => x !== id) : [...form.members, id] });

  return (
    <section className="stack-lg">
      <PageHead eyebrow="Talk" title="Chat" />
      {msg && !form && <p className="msg" role="alert">{msg}</p>}
      {channels === null && <div className="skeleton" />}
      {channels && channels.length === 0 && <p className="empty">No channels yet.</p>}
      {SECTIONS.map(([kind, label]) => {
        const list = (channels || []).filter((c) => c.kind === kind);
        if (!list.length) return null;
        return (
          <div className="stack" key={kind}>
            <div className="section-title"><p className="label">{label}</p></div>
            <div className="group">
              {list.map((c) => (
                <Link className="item pad" to={`/chat/${c.id}`} key={c.id}>
                  <span className="item-main"><strong>{c.kind === 'custom' ? '' : '# '}{c.name}</strong></span>
                  {unread[c.id] > 0 && <span className="badge" aria-label={`${unread[c.id]} unread`}>{unread[c.id] > 99 ? '99+' : unread[c.id]}</span>}
                  <IconChevron />
                </Link>
              ))}
            </div>
          </div>
        );
      })}
      {isAdmin && <button className="fab" aria-label="New group channel" onClick={openForm}><IconPlus /></button>}

      <Sheet open={!!form} onClose={() => setForm(null)} title="New group"
        footer={<button className="btn" form="new-channel" disabled={busy || !form?.name.trim()}>{busy ? 'Creating...' : 'Create group'}</button>}>
        {form && (
          <form id="new-channel" className="stack" onSubmit={create}>
            <label>Name<input value={form.name} maxLength={60} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Easter planning" required /></label>
            <div>
              <p className="label">Who can see it ({form.members.length})</p>
              <p className="hint">Admins can always see every group.</p>
            </div>
            <div className="group">
              {people.map((p) => (
                <label className="item check" key={p.id}>
                  <input type="checkbox" checked={form.members.includes(p.id)} onChange={() => toggle(p.id)} />
                  <span className="item-main"><strong>{p.full_name}</strong></span>
                </label>
              ))}
            </div>
            {msg && <p className="msg" role="alert">{msg}</p>}
          </form>
        )}
      </Sheet>
    </section>
  );
}
