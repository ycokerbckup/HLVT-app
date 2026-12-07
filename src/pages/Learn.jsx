import { useEffect, useState, useCallback } from 'react';
import { useAuth } from '../auth';
import { supabase } from '../supabase';
import { friendly } from '../errors';
import PageHead from '../components/PageHead';
import Sheet from '../components/Sheet';
import { IconPlus, IconEdit, IconTrash, IconChevron } from '../components/icons';

const KINDS = { video: 'Video', article: 'Article', doc: 'Document', note: 'Note' };
const blank = { title: '', kind: 'video', url: '', body: '', category: '', pinned: false };
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };

export default function Learn() {
  const { isAdmin } = useAuth();
  const [rows, setRows] = useState(null);
  const [cat, setCat] = useState('');
  const [sel, setSel] = useState(null);
  const [form, setForm] = useState(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('learning_posts').select('*').order('pinned', { ascending: false }).order('created_at', { ascending: false });
    if (error) return setMsg(friendly(error));
    setMsg(''); setRows(data || []);
  }, []);
  useEffect(() => { load(); }, [load]);

  const cats = [...new Set((rows || []).map((r) => r.category).filter(Boolean))].sort();
  const shown = (rows || []).filter((r) => !cat || r.category === cat);

  async function save(e) {
    e.preventDefault();
    const f = form;
    const row = { title: f.title.trim(), kind: f.kind, url: f.url.trim() || null, body: f.body.trim() || null, category: f.category.trim() || null, pinned: f.pinned };
    setBusy(true); setMsg('');
    const { error } = f.id ? await supabase.from('learning_posts').update(row).eq('id', f.id) : await supabase.from('learning_posts').insert(row);
    setBusy(false);
    if (error) return setMsg(friendly(error));
    setForm(null); load();
  }
  async function remove(p) {
    if (!window.confirm(`Delete "${p.title}"?`)) return;
    const { error } = await supabase.from('learning_posts').delete().eq('id', p.id);
    if (error) return setMsg(friendly(error));
    setSel(null); load();
  }

  return (
    <section className="stack-lg">
      <PageHead eyebrow="Grow" title="Learn" />
      {cats.length > 0 && (
        <div className="pill-row" role="group" aria-label="Filter by topic">
          <button className={cat === '' ? 'pill on' : 'pill'} onClick={() => setCat('')}>All</button>
          {cats.map((c) => <button key={c} className={cat === c ? 'pill on' : 'pill'} onClick={() => setCat(c)}>{c}</button>)}
        </div>
      )}
      {msg && !form && <p className="msg" role="alert">{msg}</p>}
      {rows === null && <div className="skeleton" />}
      {rows && shown.length === 0 && <p className="empty">{isAdmin ? 'Nothing here yet. Tap + to share a video, link or note.' : 'Nothing has been shared yet.'}</p>}
      {shown.length > 0 && (
        <div className="group">
          {shown.map((p) => (
            <button className="item pad" key={p.id} onClick={() => setSel(p)}>
              <span className="item-main"><strong>{p.title}</strong><span className="hint">{[KINDS[p.kind], p.category, p.url && host(p.url)].filter(Boolean).join(' · ')}</span></span>
              {p.pinned && <span className="badge soft">Pinned</span>}<IconChevron />
            </button>
          ))}
        </div>
      )}
      {isAdmin && <button className="fab" aria-label="Add to Learn" onClick={() => { setMsg(''); setForm({ ...blank }); }}><IconPlus /></button>}

      <Sheet open={!!sel} onClose={() => setSel(null)} title={sel?.title || ''}
        actions={isAdmin && sel && (<>
          <button className="icon-btn" aria-label="Edit" onClick={() => { setMsg(''); setForm({ ...blank, ...sel, url: sel.url || '', body: sel.body || '', category: sel.category || '' }); setSel(null); }}><IconEdit /></button>
          <button className="icon-btn" aria-label="Delete" onClick={() => remove(sel)}><IconTrash /></button>
        </>)}
        footer={sel?.url && <a className="btn" href={sel.url} target="_blank" rel="noopener noreferrer">Open {sel.kind === 'video' ? 'video' : 'link'}</a>}>
        {sel && (
          <div className="stack">
            <p className="hint">{[KINDS[sel.kind], sel.category].filter(Boolean).join(' · ')}</p>
            {sel.body && <p style={{ whiteSpace: 'pre-wrap' }}>{sel.body}</p>}
            {sel.url && <p className="hint" style={{ overflowWrap: 'anywhere' }}>{host(sel.url)}</p>}
          </div>
        )}
      </Sheet>

      <Sheet open={!!form} onClose={() => setForm(null)} title={form?.id ? 'Edit' : 'Add to Learn'}
        footer={<button className="btn" form="learn-form" disabled={busy || !form?.title.trim() || !(form?.url.trim() || form?.body.trim())}>{busy ? 'Saving...' : 'Save'}</button>}>
        {form && (
          <form id="learn-form" className="stack" onSubmit={save}>
            <label>Title<input value={form.title} maxLength={140} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Three-point lighting basics" /></label>
            <label>Type
              <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>{Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            </label>
            <label>Link (YouTube, Instagram, Drive...)<input type="url" inputMode="url" value={form.url} maxLength={500} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://" /></label>
            <label>Note<textarea rows={4} value={form.body} maxLength={3000} onChange={(e) => setForm({ ...form, body: e.target.value })} placeholder="Why this is worth watching" /></label>
            <label>Topic (optional)<input value={form.category} maxLength={40} onChange={(e) => setForm({ ...form, category: e.target.value })} placeholder="Lighting" /></label>
            <label className="item check"><input type="checkbox" checked={form.pinned} onChange={(e) => setForm({ ...form, pinned: e.target.checked })} /><span className="item-main"><strong>Pin to the top</strong></span></label>
            {msg && <p className="msg" role="alert">{msg}</p>}
          </form>
        )}
      </Sheet>
    </section>
  );
}
