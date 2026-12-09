import { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import { useAuth } from '../auth';
import { supabase } from '../supabase';
import { friendly } from '../errors';
import PageHead from '../components/PageHead';
import Sheet from '../components/Sheet';
import { IconPlus, IconEdit, IconTrash, IconChevron, IconGear, IconPlay, IconFile, IconLink, IconNote, IconRefresh } from '../components/icons';

const KINDS = {
  video: { label: 'Video', icon: <IconPlay />, title: 'Three-point lighting in ten minutes', linkLabel: 'Video link', linkHint: 'https://youtube.com/watch?v=... or an Instagram link', noteLabel: 'What should people look for? (optional)', notePh: 'Watch the part about key light placement.' },
  article: { label: 'Article', icon: <IconLink />, title: 'How to light a church stage', linkLabel: 'Article link', linkHint: 'https://', noteLabel: 'Why is it worth reading? (optional)', notePh: 'A short line on what the team will learn.' },
  doc: { label: 'Document', icon: <IconFile />, title: 'Camera setup checklist', linkLabel: 'Document link', linkHint: 'https://drive.google.com/...', noteLabel: 'What is in it? (optional)', notePh: 'Which sections matter most.' },
  note: { label: 'Note', icon: <IconNote />, title: 'Tip: keep your elbows in', noteLabel: 'Note', notePh: 'Write the tip, reminder or lesson here.' },
};
const TYPE_FILTERS = [['all', 'Everything'], ['video', 'Videos'], ['doc', 'Documents'], ['article', 'Articles'], ['note', 'Notes']];
const MAX_MB = 20;
const ACCEPT = '.pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.png,.jpg,.jpeg';
const blank = { title: '', kind: 'video', url: '', body: '', category: '', pinned: false, mode: 'upload', file: null };

const ytId = (u) => { try { const x = new URL(u); if (x.hostname === 'youtu.be') return x.pathname.slice(1, 12); if (/youtube\.com$/.test(x.hostname)) return x.searchParams.get('v') || (x.pathname.match(/\/(?:shorts|embed|live)\/([\w-]{11})/) || [])[1] || null; } catch { /* not a url */ } return null; };
const thumb = (id) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const ago = (iso) => {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  if (s < 86400 * 30) return `${Math.round(s / 86400)}d ago`;
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};
const size = (b) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const safeName = (n) => n.replace(/[^A-Za-z0-9._-]+/g, '_').slice(-80);

function Thumb({ id, className = 'vthumb' }) {
  const [bad, setBad] = useState(false);
  return (
    <span className={className}>
      {id && !bad && <img src={thumb(id)} alt="" loading="lazy" onError={() => setBad(true)} />}
      <span className="play"><IconPlay /></span>
    </span>
  );
}

function Carousel({ slides, onOpen }) {
  const ref = useRef(null);
  const [i, setI] = useState(0);
  const hold = useRef(false);
  useEffect(() => {
    if (slides.length < 2 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const t = setInterval(() => {
      const el = ref.current;
      if (!el || hold.current || document.hidden) return;
      const next = (Math.round(el.scrollLeft / el.clientWidth) + 1) % slides.length;
      el.scrollTo({ left: next * el.clientWidth, behavior: 'smooth' });
    }, 5000);
    return () => clearInterval(t);
  }, [slides.length]);
  const onScroll = () => { const el = ref.current; if (el) setI(Math.round(el.scrollLeft / (el.clientWidth || 1))); };
  const release = () => setTimeout(() => { hold.current = false; }, 4000);
  return (
    <div className="carousel" onTouchStart={() => { hold.current = true; }} onTouchEnd={release} onMouseEnter={() => { hold.current = true; }} onMouseLeave={release}>
      <div className="carousel-track" ref={ref} onScroll={onScroll} role="region" aria-label="Featured" aria-roledescription="carousel">
        {slides.map((s) => (
          <button className="slide" key={s.key} onClick={() => onOpen(s)} aria-label={`${s.title}, ${s.meta}`}>
            {s.yt && <img src={thumb(s.yt)} alt="" onError={(e) => { e.currentTarget.style.display = 'none'; }} />}
            <span className="slide-body">
              <span className="slide-tag">{s.tag}</span>
              <strong>{s.title}</strong>
              <span className="slide-meta">{s.meta}</span>
            </span>
            <span className="play"><IconPlay /></span>
          </button>
        ))}
      </div>
      {slides.length > 1 && <div className="dots" aria-hidden="true">{slides.map((s, n) => <i key={s.key} className={n === i ? 'on' : ''} />)}</div>}
    </div>
  );
}

export default function Learn() {
  const { isAdmin, isHod, profile } = useAuth();
  const [posts, setPosts] = useState(null);
  const [channels, setChannels] = useState([]);
  const [videos, setVideos] = useState([]);
  const [src, setSrc] = useState('all');
  const [type, setType] = useState('all');
  const [sel, setSel] = useState(null); // {kind:'video'|'post', ...}
  const [signed, setSigned] = useState('');
  const [form, setForm] = useState(null);
  const [sources, setSources] = useState(false);
  const [chInput, setChInput] = useState('');
  const [msg, setMsg] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [p, c, v] = await Promise.all([
      supabase.from('learning_posts').select('*').order('pinned', { ascending: false }).order('created_at', { ascending: false }),
      supabase.from('learning_channels').select('id,name,youtube_id,last_synced_at,created_by').order('name'),
      supabase.from('learning_videos').select('video_id,channel_id,title,description,published_at').order('published_at', { ascending: false }).limit(200),
    ]);
    if (p.error || c.error || v.error) return setMsg(friendly(p.error || c.error || v.error));
    setMsg(''); setPosts(p.data || []); setChannels(c.data || []); setVideos(v.data || []);
  }, []);
  useEffect(() => { load(); }, [load]);
  // pull fresh videos in the background (the server only fetches channels that are stale)
  useEffect(() => {
    supabase.functions.invoke('youtube-sync', { body: { action: 'sync' } }).then(({ data }) => { if (data?.ok && data.videos > 0) load(); }).catch(() => {});
  }, [load]);

  const chName = useMemo(() => Object.fromEntries(channels.map((c) => [c.id, c.name])), [channels]);

  const slides = useMemo(() => {
    const pinned = (posts || []).filter((p) => p.pinned).map((p) => ({ key: 'p' + p.id, title: p.title, tag: 'Pinned', meta: [KINDS[p.kind].label, p.category].filter(Boolean).join(' · '), yt: p.url ? ytId(p.url) : null, item: { type: 'post', post: p } }));
    const latest = videos.slice(0, 6).map((v) => ({ key: 'v' + v.video_id, title: v.title, tag: 'New', meta: `${chName[v.channel_id] || 'YouTube'} · ${ago(v.published_at)}`, yt: v.video_id, item: { type: 'video', video: v } }));
    return [...pinned, ...latest].slice(0, 8);
  }, [posts, videos, chName]);

  const library = useMemo(() => (posts || []).filter((p) => type === 'all' || p.kind === type), [posts, type]);
  const byChannel = useMemo(() => channels.map((c) => ({ c, list: videos.filter((v) => v.channel_id === c.id) })).filter((x) => x.list.length), [channels, videos]);
  const showFeed = type === 'all' && src === 'all';
  const channelSel = channels.find((c) => c.id === src);

  async function open(item) {
    setSel(item); setSigned('');
    if (item.type === 'post' && item.post.file_path) {
      const { data } = await supabase.storage.from('learning-files').createSignedUrl(item.post.file_path, 3600, { download: false });
      setSigned(data?.signedUrl || '');
    }
  }

  async function addChannel(e) {
    e.preventDefault();
    setBusy(true); setNote(''); setMsg('');
    const { data, error } = await supabase.functions.invoke('youtube-sync', { body: { action: 'add', input: chInput } });
    setBusy(false);
    if (error || !data?.ok) return setMsg(friendly(new Error(data?.error || error?.message || 'yt_failed')));
    setChInput(''); setNote(`Added ${data.name} with ${data.videos} videos.`); load();
  }
  async function refreshAll() {
    setBusy(true); setNote(''); setMsg('');
    const { data, error } = await supabase.functions.invoke('youtube-sync', { body: { action: 'sync', force: true } });
    setBusy(false);
    if (error || !data?.ok) return setMsg(friendly(new Error(data?.error || 'yt_failed')));
    setNote(data.failed ? `Updated ${data.synced}, ${data.failed} could not be reached.` : 'Up to date.'); load();
  }
  async function dropChannel(c) {
    if (!window.confirm(`Remove ${c.name}? Its videos leave the feed.`)) return;
    const { error } = await supabase.from('learning_channels').delete().eq('id', c.id);
    if (error) return setMsg(friendly(error));
    if (src === c.id) setSrc('all');
    load();
  }

  function setKind(kind) { setForm((f) => ({ ...f, kind, url: kind === 'note' ? '' : f.url, file: kind === 'doc' ? f.file : null })); }
  function pickFile(e) {
    const f = e.target.files?.[0];
    if (!f) return;
    if (f.size > MAX_MB * 1048576) { setMsg(`That file is larger than ${MAX_MB} MB.`); e.target.value = ''; return; }
    setMsg(''); setForm((x) => ({ ...x, file: f, title: x.title || f.name.replace(/\.[^.]+$/, '') }));
  }
  const formReady = form && form.title.trim() && (
    form.kind === 'note' ? form.body.trim()
      : form.kind === 'doc' ? (form.mode === 'upload' ? (form.file || form.file_path) : /^https?:\/\//i.test(form.url.trim()))
        : /^https?:\/\//i.test(form.url.trim()));

  async function save(e) {
    e.preventDefault();
    const f = form;
    setBusy(true); setMsg('');
    const row = { title: f.title.trim(), kind: f.kind, category: f.category.trim() || null, pinned: f.pinned, body: f.body.trim() || null,
      url: f.kind === 'note' || (f.kind === 'doc' && f.mode === 'upload') ? null : f.url.trim() };
    let oldPath = f.id ? f.file_path : null;
    if (f.kind === 'doc' && f.mode === 'upload') {
      if (f.file) {
        const path = `${crypto.randomUUID()}/${safeName(f.file.name)}`;
        const up = await supabase.storage.from('learning-files').upload(path, f.file, { contentType: f.file.type || undefined });
        if (up.error) { setBusy(false); return setMsg(friendly(up.error)); }
        Object.assign(row, { file_path: path, file_name: f.file.name, file_size: f.file.size });
      } else Object.assign(row, { file_path: f.file_path, file_name: f.file_name, file_size: f.file_size }), oldPath = null;
    } else Object.assign(row, { file_path: null, file_name: null, file_size: null });
    const { error } = f.id ? await supabase.from('learning_posts').update(row).eq('id', f.id) : await supabase.from('learning_posts').insert(row);
    setBusy(false);
    if (error) { if (row.file_path && f.file) supabase.storage.from('learning-files').remove([row.file_path]); return setMsg(friendly(error)); }
    if (oldPath && oldPath !== row.file_path) supabase.storage.from('learning-files').remove([oldPath]);
    setForm(null); load();
  }
  async function remove(p) {
    if (!window.confirm(`Delete "${p.title}"?`)) return;
    const { error } = await supabase.from('learning_posts').delete().eq('id', p.id);
    if (error) return setMsg(friendly(error));
    if (p.file_path) supabase.storage.from('learning-files').remove([p.file_path]);
    setSel(null); load();
  }

  const post = sel?.type === 'post' ? sel.post : null;
  const vid = sel?.type === 'video' ? sel.video : null;
  const embedId = vid ? vid.video_id : post?.url ? ytId(post.url) : null;
  const K = form ? KINDS[form.kind] : null;

  const VCard = ({ v }) => (
    <button className="vcard" onClick={() => open({ type: 'video', video: v })}>
      <Thumb id={v.video_id} />
      <strong>{v.title}</strong>
      <span className="hint">{chName[v.channel_id]} · {ago(v.published_at)}</span>
    </button>
  );

  return (
    <section className="stack-lg">
      <PageHead title="Learn" action={isAdmin && <button className="icon-btn" aria-label="Manage YouTube channels" onClick={() => { setMsg(''); setNote(''); setSources(true); }}><IconGear /></button>} />
      {msg && !form && !sources && <p className="msg" role="alert">{msg}</p>}

      <div className="stack" style={{ gap: 8 }}>
        <div className="pill-row" role="group" aria-label="Source">
          <button className={src === 'all' ? 'pill on' : 'pill'} onClick={() => setSrc('all')}>All</button>
          {channels.map((c) => <button key={c.id} className={src === c.id ? 'pill on' : 'pill'} onClick={() => { setSrc(c.id); setType('all'); }}>{c.name}</button>)}
          <button className={src === 'library' ? 'pill on' : 'pill'} onClick={() => setSrc('library')}>Library</button>
        </div>
        {!channelSel && (
          <div className="pill-row" role="group" aria-label="Type">
            {TYPE_FILTERS.map(([k, l]) => <button key={k} className={type === k ? 'pill on' : 'pill'} onClick={() => setType(k)}>{l}</button>)}
          </div>
        )}
      </div>

      {posts === null && <div className="skeleton" />}

      {posts && showFeed && slides.length > 0 && <Carousel slides={slides} onOpen={(s) => open(s.item)} />}

      {posts && showFeed && byChannel.map(({ c, list }) => (
        <div className="stack" key={c.id} style={{ gap: 10 }}>
          <button className="section-title link-btn" style={{ justifyContent: 'space-between', width: '100%', textDecoration: 'none' }} onClick={() => setSrc(c.id)}>
            <span className="label">{c.name}</span><IconChevron />
          </button>
          <div className="rail">{list.slice(0, 8).map((v) => <VCard key={v.video_id} v={v} />)}</div>
        </div>
      ))}

      {posts && channelSel && (
        videos.filter((v) => v.channel_id === channelSel.id).length === 0
          ? <p className="empty">No videos yet. They appear after the next update.</p>
          : <div className="vgrid">{videos.filter((v) => v.channel_id === channelSel.id).map((v) => <VCard key={v.video_id} v={v} />)}</div>
      )}

      {posts && !channelSel && (src === 'all' || src === 'library') && (type !== 'all' || src === 'library' || showFeed) && (
        <div className="stack" style={{ gap: 10 }}>
          {showFeed && library.length > 0 && <div className="section-title"><p className="label">Library</p></div>}
          {library.length === 0 && (type !== 'all' || src === 'library') && <p className="empty">{isAdmin ? 'Nothing here yet. Tap + to share something.' : 'Nothing has been shared here yet.'}</p>}
          {library.length > 0 && (
            <div className="group">
              {library.map((p) => (
                <button className="item pad" key={p.id} onClick={() => open({ type: 'post', post: p })}>
                  <span className="initials" aria-hidden="true">{KINDS[p.kind].icon}</span>
                  <span className="item-main"><strong>{p.title}</strong><span className="hint">{[KINDS[p.kind].label, p.category, p.file_name ? size(p.file_size) : p.url && host(p.url)].filter(Boolean).join(' · ')}</span></span>
                  {p.pinned && <span className="badge soft">Pinned</span>}<IconChevron />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {posts && showFeed && slides.length === 0 && library.length === 0 && byChannel.length === 0 && <p className="empty">{isAdmin ? 'Nothing here yet. Add a YouTube channel with the gear, or tap + to share a file or link.' : 'Nothing has been shared yet.'}</p>}

      {isAdmin && <button className="fab" aria-label="Add to Learn" onClick={() => { setMsg(''); setForm({ ...blank }); }}><IconPlus /></button>}

      <Sheet open={!!sel} onClose={() => setSel(null)} title={vid ? 'Video' : post?.title || ''}
        actions={isAdmin && post && (<>
          <button className="icon-btn" aria-label="Edit" onClick={() => { setMsg(''); setForm({ ...blank, ...post, url: post.url || '', body: post.body || '', category: post.category || '', mode: post.file_path || !post.url ? 'upload' : 'link', file: null }); setSel(null); }}><IconEdit /></button>
          {(isHod || post.created_by === profile.id) && <button className="icon-btn" aria-label="Delete" onClick={() => remove(post)}><IconTrash /></button>}
        </>)}
        footer={(() => {
          if (vid) return <a className="btn" href={`https://www.youtube.com/watch?v=${vid.video_id}`} target="_blank" rel="noopener noreferrer">Open on YouTube</a>;
          if (post?.file_path) return signed ? <a className="btn" href={signed} target="_blank" rel="noopener noreferrer">Open {post.file_name}</a> : <button className="btn" disabled>Preparing file...</button>;
          if (post?.url) return <a className="btn" href={post.url} target="_blank" rel="noopener noreferrer">{embedId ? 'Open on YouTube' : 'Open link'}</a>;
          return null;
        })()}>
        {sel && (
          <div className="stack">
            {embedId && <div className="player"><iframe title="Video player" src={`https://www.youtube-nocookie.com/embed/${embedId}?rel=0&playsinline=1`} allow="accelerometer; encrypted-media; picture-in-picture; fullscreen" allowFullScreen loading="lazy" /></div>}
            {vid && <><h3 className="vtitle">{vid.title}</h3><p className="hint">{chName[vid.channel_id]} · {ago(vid.published_at)}</p>{vid.description && <p className="clamp">{vid.description}</p>}</>}
            {post && <p className="hint">{[KINDS[post.kind].label, post.category, post.file_name && `${post.file_name} (${size(post.file_size)})`].filter(Boolean).join(' · ')}</p>}
            {post?.body && <p style={{ whiteSpace: 'pre-wrap' }}>{post.body}</p>}
          </div>
        )}
      </Sheet>

      <Sheet open={sources} onClose={() => setSources(false)} title="YouTube channels">
        <div className="stack">
          <p className="hint">Add the channels you want the team to learn from. Their latest videos appear in the feed automatically.</p>
          <form className="stack" onSubmit={addChannel}>
            <label>Channel link or @handle<input value={chInput} onChange={(e) => setChInput(e.target.value)} placeholder="https://youtube.com/@channelname" autoCapitalize="none" autoCorrect="off" /></label>
            <button className="btn" disabled={busy || !chInput.trim()}>{busy ? 'Working...' : 'Add channel'}</button>
          </form>
          {msg && <p className="msg" role="alert">{msg}</p>}
          {note && <p className="hint" role="status">{note}</p>}
          {channels.length > 0 && (
            <div className="group plain">
              {channels.map((c) => (
                <div className="item" key={c.id}>
                  <span className="item-main"><strong>{c.name}</strong><span className="hint">{c.last_synced_at ? `Updated ${ago(c.last_synced_at)}` : 'Not updated yet'}</span></span>
                  {(isHod || c.created_by === profile.id) && <button className="icon-btn" aria-label={`Remove ${c.name}`} onClick={() => dropChannel(c)}><IconTrash /></button>}
                </div>
              ))}
            </div>
          )}
          {channels.length > 0 && <button className="btn ghost" onClick={refreshAll} disabled={busy}><IconRefresh />Update now</button>}
        </div>
      </Sheet>

      <Sheet open={!!form} onClose={() => setForm(null)} title={form?.id ? 'Edit' : 'Add to Learn'}
        footer={<button className="btn" form="learn-form" disabled={busy || !formReady}>{busy ? 'Saving...' : 'Save'}</button>}>
        {form && (
          <form id="learn-form" className="stack" onSubmit={save}>
            <label>Type
              <select value={form.kind} onChange={(e) => setKind(e.target.value)}>{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
            </label>
            <label>Title<input value={form.title} maxLength={140} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder={K.title} /></label>

            {form.kind === 'doc' && (
              <div className="tabs" role="tablist">
                <button type="button" className={form.mode === 'upload' ? 'tab on' : 'tab'} onClick={() => setForm({ ...form, mode: 'upload' })}>Upload file</button>
                <button type="button" className={form.mode === 'link' ? 'tab on' : 'tab'} onClick={() => setForm({ ...form, mode: 'link' })}>Paste link</button>
              </div>
            )}
            {form.kind === 'doc' && form.mode === 'upload' && (
              <label>File (PDF, Word, PowerPoint, Excel, image · up to {MAX_MB} MB)
                <input type="file" accept={ACCEPT} onChange={pickFile} />
                {(form.file || form.file_name) && <span className="hint">{form.file ? `${form.file.name} (${size(form.file.size)})` : `Current: ${form.file_name}. Choose a file to replace it.`}</span>}
              </label>
            )}
            {form.kind !== 'note' && !(form.kind === 'doc' && form.mode === 'upload') && (
              <label>{K.linkLabel}<input type="url" inputMode="url" value={form.url} maxLength={500} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder={K.linkHint} autoCapitalize="none" /></label>
            )}
            <label>{K.noteLabel}<textarea rows={form.kind === 'note' ? 6 : 3} value={form.body} maxLength={3000} onChange={(e) => setForm({ ...form, body: e.target.value })} placeholder={K.notePh} /></label>
            <label>Topic (optional)<input value={form.category} maxLength={40} onChange={(e) => setForm({ ...form, category: e.target.value })} placeholder="Lighting" /></label>
            <label className="item check"><input type="checkbox" checked={form.pinned} onChange={(e) => setForm({ ...form, pinned: e.target.checked })} /><span className="item-main"><strong>Feature in the carousel</strong></span></label>
            {msg && <p className="msg" role="alert">{msg}</p>}
          </form>
        )}
      </Sheet>
    </section>
  );
}
