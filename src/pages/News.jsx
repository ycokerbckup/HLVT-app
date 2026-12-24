import Switch from '../components/Switch.jsx';
import { useEffect, useState, useCallback } from 'react';
import { supabase } from '../supabase';
import { friendly } from '../errors';
import { useAuth } from '../auth';
import PageHead from '../components/PageHead';
import Sheet from '../components/Sheet';
import { IconPlus, IconTrash } from '../components/icons';
import { fmtStamp } from '../calendar/lib';

const PAGE = 15;

export default function News() {
  const { profile, isAdmin } = useAuth();
  const [meta, setMeta] = useState({});
  const [rows, setRows] = useState([]);
  const [fresh, setFresh] = useState(new Set());
  const [page, setPage] = useState(0);
  const [more, setMore] = useState(false);
  const [from, setFrom] = useState('');
  const [msg, setMsg] = useState('');
  const [teams, setTeams] = useState([]);
  const [seen, setSeen] = useState({});
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState(false);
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
      .select('id,title,body,pinned,kind,expires_at,created_at,author_id,team_id,author:author_id(full_name),team:team_id(name)')
      .order('pinned', { ascending: false }).order('created_at', { ascending: false })
      .range(page * PAGE, page * PAGE + PAGE);
    if (from) q = q.gte('created_at', new Date(`${from}T00:00:00`).toISOString());
    const { data, error } = await q;
    if (error) return setMsg(friendly(error));
    setMsg('');
    const list = data.slice(0, PAGE);
    setMore(data.length > PAGE);
    setRows(list);
    if (!list.length) return;
    const ids = list.map((r) => r.id);
    const { data: mine } = await supabase.from('announcement_reads').select('announcement_id').eq('profile_id', profile.id).in('announcement_id', ids);
    const read = new Set((mine || []).map((r) => r.announcement_id));
    const unread = ids.filter((i) => !read.has(i));
    setFresh(new Set(unread));
    if (unread.length)
      await supabase.from('announcement_reads').upsert(unread.map((announcement_id) => ({ announcement_id, profile_id: profile.id })),
        { onConflict: 'announcement_id,profile_id', ignoreDuplicates: true });
    const { data: info, error: metaError } = await supabase.rpc('announcement_meta', { p_ids: ids });
    if (metaError) return setMsg(friendly(metaError));
    setMeta(Object.fromEntries((info || []).map((m) => [m.id, m])));
  }, [page, from, profile.id]);
  useEffect(() => { load(); }, [load]);

  async function post(e) {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabase.from('announcements').insert({
      author_id: profile.id, title: form.title.trim(), body: form.body.trim(), team_id: form.team_id || null, pinned: form.pinned,
    });
    setBusy(false);
    if (error) return setMsg(friendly(error));
    setForm(null); setPage(0); load();
  }
  async function remove(id) {
    if (!window.confirm('Delete this announcement for everyone?')) return;
    const { error } = await supabase.from('announcements').delete().eq('id', id);
    if (error) return setMsg(friendly(error));
    load();
  }
  async function toggleSeen(id) {
    if (seen[id]) return setSeen({ ...seen, [id]: null });
    const { data, error } = await supabase.rpc('announcement_readers', { p_id: id });
    if (error) return setMsg(friendly(error));
    setSeen({ ...seen, [id]: data });
  }
  const canDelete = (r) => meta[r.id]?.can_delete;
  const left = (iso) => { const h = Math.ceil((new Date(iso) - Date.now()) / 36e5); return h < 1 ? 'Clears soon' : h < 48 ? `Clears in ${h}h` : `Clears in ${Math.ceil(h / 24)} days`; };

  return (
    <section className="stack-lg">
      <PageHead title="News"
        action={<button className="link-btn" aria-expanded={filter} onClick={() => { setFilter(!filter); if (filter) { setFrom(''); setPage(0); } }}>{filter ? 'Hide filter' : 'Filter by date'}</button>} />
      {filter && (
        <label className="inline">Posted since<input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(0); }} /></label>
      )}
      {msg && <p className="msg" role="alert">{msg}</p>}
      {rows.length === 0 && <p className="empty">No announcements yet.</p>}

      <div className="stack">
        {rows.map((r) => (
          <article className="card stack" key={r.id}>
            <div className="between">
              <div className="meta">
                {r.pinned && <span className="badge">Pinned</span>}
                {fresh.has(r.id) && <span className="badge">New</span>}
                <span className="chip">{r.kind === 'festive' ? 'Greeting' : r.team ? r.team.name : 'Everyone'}</span>
              </div>
              {canDelete(r) && <button className="icon-btn danger" aria-label="Delete announcement" onClick={() => remove(r.id)}><IconTrash /></button>}
            </div>
            <h2>{r.title}</h2>
            <p className="body">{r.body}</p>
            <div className="between">
              <p className="hint">{r.kind === 'festive' ? 'HLVT greeting' : r.author?.full_name || 'Admin'} · {fmtStamp(r.created_at)}{r.expires_at ? ` · ${left(r.expires_at)}` : ''}</p>
              {meta[r.id] && <button className="link-btn" onClick={() => toggleSeen(r.id)}>{seen[r.id] ? 'Hide readers' : `Seen by ${meta[r.id].seen} of ${meta[r.id].audience}`}</button>}
            </div>
            {seen[r.id] && (
              <div className="list">
                <p className="label">{seen[r.id].length} seen</p>
                {seen[r.id].map((s, i) => <div className="list-row" key={i}><span>{s.full_name}</span><span className="hint">{fmtStamp(s.read_at)}</span></div>)}
              </div>
            )}
          </article>
        ))}
      </div>

      {(page > 0 || more) && (
        <div className="pager">
          <button className="link-btn" disabled={page === 0} onClick={() => setPage(page - 1)}>Newer</button>
          <button className="link-btn" disabled={!more} onClick={() => setPage(page + 1)}>Older</button>
        </div>
      )}
      {canPost && <button className="fab" aria-label="New announcement" onClick={() => setForm({ title: '', body: '', team_id: isAdmin ? '' : teams[0]?.id || '', pinned: false })}><IconPlus /></button>}

      <Sheet open={!!form} onClose={() => setForm(null)} title="New announcement"
        footer={<><button form="news-form" className="btn" disabled={busy || (!isAdmin && !form?.team_id)}>{busy ? 'Posting...' : 'Post'}</button></>}>
        {form && (
          <form id="news-form" className="stack" onSubmit={post}>
            <label>Title<input value={form.title} maxLength={140} onChange={(e) => setForm({ ...form, title: e.target.value })} required /></label>
            <label>Message<textarea rows={6} value={form.body} maxLength={5000} onChange={(e) => setForm({ ...form, body: e.target.value })} required /></label>
            <label>Send to
              <select value={form.team_id} onChange={(e) => setForm({ ...form, team_id: e.target.value })}>
                {isAdmin && <option value="">Everyone</option>}
                {teams.map((t) => <option key={t.id} value={t.id}>{t.name} only</option>)}
              </select>
            </label>
            <label className="check"><input type="checkbox" checked={form.pinned} onChange={(e) => setForm({ ...form, pinned: e.target.checked })} /> Pin to top</label>
          </form>
        )}
      </Sheet>
    </section>
  );
}
