import { useEffect, useState, useCallback } from 'react';
import { supabase } from '../supabase';
import { friendly } from '../errors';
import { useAuth } from '../auth';

const PAGE = 15;
const fmt = (d) => new Date(d).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

export default function News() {
  const { profile, isAdmin } = useAuth();
  const [rows, setRows] = useState([]);
  const [fresh, setFresh] = useState(new Set());
  const [page, setPage] = useState(0);
  const [more, setMore] = useState(false);
  const [from, setFrom] = useState('');
  const [msg, setMsg] = useState('');
  const [teams, setTeams] = useState([]); // teams this person may post to
  const [seen, setSeen] = useState({}); // announcement id -> list of readers
  const [form, setForm] = useState({ title: '', body: '', team_id: '', pinned: false });
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);

  const canPost = isAdmin || teams.length > 0;

  useEffect(() => {
    (async () => {
      const q = isAdmin
        ? supabase.from('teams').select('id,name').order('name')
        : supabase.from('team_members').select('team:team_id(id,name)').eq('profile_id', profile.id).eq('is_lead', true);
      const { data } = await q;
      setTeams(isAdmin ? data || [] : (data || []).map((r) => r.team).filter(Boolean));
    })();
  }, [isAdmin, profile.id]);

  const load = useCallback(async () => {
    let q = supabase.from('announcements')
      .select('id,title,body,pinned,created_at,author_id,team_id,author:author_id(full_name),team:team_id(name)')
      .order('pinned', { ascending: false }).order('created_at', { ascending: false })
      .range(page * PAGE, page * PAGE + PAGE);
    if (from) q = q.gte('created_at', from);
    const { data, error } = await q;
    if (error) return setMsg(friendly(error));
    setMsg('');
    const list = data.slice(0, PAGE);
    setMore(data.length > PAGE);
    setRows(list);
    if (!list.length) return;
    const ids = list.map((r) => r.id);
    const { data: mine } = await supabase.from('announcement_reads').select('announcement_id')
      .eq('profile_id', profile.id).in('announcement_id', ids);
    const read = new Set((mine || []).map((r) => r.announcement_id));
    const unread = ids.filter((i) => !read.has(i));
    setFresh(new Set(unread));
    if (unread.length)
      await supabase.from('announcement_reads')
        .upsert(unread.map((announcement_id) => ({ announcement_id, profile_id: profile.id })),
          { onConflict: 'announcement_id,profile_id', ignoreDuplicates: true });
  }, [page, from, profile.id]);

  useEffect(() => { load(); }, [load]);

  async function post(e) {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabase.from('announcements').insert({
      author_id: profile.id, title: form.title.trim(), body: form.body.trim(),
      team_id: form.team_id || null, pinned: form.pinned,
    });
    setBusy(false);
    if (error) return setMsg(friendly(error));
    setForm({ title: '', body: '', team_id: '', pinned: false });
    setOpen(false);
    setPage(0);
    load();
  }

  async function remove(id) {
    if (!window.confirm('Delete this announcement for everyone?')) return;
    const { error } = await supabase.from('announcements').delete().eq('id', id);
    if (error) return setMsg(friendly(error));
    load();
  }

  async function toggleSeen(id) {
    if (seen[id]) return setSeen({ ...seen, [id]: null });
    const { data, error } = await supabase.from('announcement_reads')
      .select('read_at, who:profile_id(full_name)').eq('announcement_id', id).order('read_at');
    if (error) return setMsg(friendly(error));
    setSeen({ ...seen, [id]: data });
  }

  const mayManage = (r) => isAdmin || (r.author_id === profile.id && r.team_id);

  return (
    <section>
      <h1 className="display">News</h1>
      {canPost && !open && <button className="btn" onClick={() => setOpen(true)}>New announcement</button>}
      {open && (
        <form className="card" onSubmit={post}>
          <label>Title<input value={form.title} maxLength={140} onChange={(e) => setForm({ ...form, title: e.target.value })} required /></label>
          <label>Message
            <textarea value={form.body} maxLength={5000} rows={5} onChange={(e) => setForm({ ...form, body: e.target.value })} required />
          </label>
          <label>Send to
            <select value={form.team_id} onChange={(e) => setForm({ ...form, team_id: e.target.value })}>
              {isAdmin && <option value="">Everyone</option>}
              {!isAdmin && <option value="" disabled>Choose a team</option>}
              {teams.map((t) => <option key={t.id} value={t.id}>{t.name} only</option>)}
            </select>
          </label>
          <label className="check"><input type="checkbox" checked={form.pinned} onChange={(e) => setForm({ ...form, pinned: e.target.checked })} /> Pin to top</label>
          <button className="btn" disabled={busy || (!isAdmin && !form.team_id)}>{busy ? 'Posting...' : 'Post'}</button>
          <button type="button" className="btn ghost" onClick={() => setOpen(false)}>Cancel</button>
        </form>
      )}
      <label className="inline">Posted since
        <input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(0); }} />
      </label>
      {msg && <p className="msg" role="alert">{msg}</p>}
      {rows.length === 0 && <p className="hint">No announcements yet.</p>}
      {rows.map((r) => (
        <article className="card" key={r.id}>
          <div className="meta">
            {r.pinned && <span className="chip">Pinned</span>}
            {fresh.has(r.id) && <span className="chip dark">New</span>}
            <span className="chip">{r.team ? r.team.name : 'Everyone'}</span>
          </div>
          <h2>{r.title}</h2>
          <p className="body">{r.body}</p>
          <p className="hint">{r.author?.full_name || 'Admin'} · {fmt(r.created_at)}</p>
          {mayManage(r) && (
            <div className="actions">
              <button className="btn sm ghost" onClick={() => toggleSeen(r.id)}>{seen[r.id] ? 'Hide' : 'Seen by'}</button>
              <button className="btn sm ghost" onClick={() => remove(r.id)}>Delete</button>
            </div>
          )}
          {seen[r.id] && (
            <div className="hint">
              <strong>{seen[r.id].length} seen</strong>
              {seen[r.id].map((s, i) => <div key={i}>{s.who?.full_name} · {fmt(s.read_at)}</div>)}
            </div>
          )}
        </article>
      ))}
      <div className="pager">
        <button className="btn sm ghost" disabled={page === 0} onClick={() => setPage(page - 1)}>Newer</button>
        <button className="btn sm ghost" disabled={!more} onClick={() => setPage(page + 1)}>Older</button>
      </div>
    </section>
  );
}
