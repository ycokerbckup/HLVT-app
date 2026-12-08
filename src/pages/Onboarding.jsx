import { useEffect, useRef, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth';
import { supabase } from '../supabase';
import { friendly } from '../errors';
import PageHead from '../components/PageHead';
import Sheet from '../components/Sheet';
import { IconPlus, IconEdit, IconTrash, IconCheck, IconChevron } from '../components/icons';

const PER_WORD = 0.2; // seconds a person needs per word, enforced again on the server
const words = (t) => (t.trim() ? t.trim().split(/\s+/).length : 0);
const LINKS = [['', 'None'], ['/chat', 'Chat'], ['/calendar', 'Calendar'], ['/inventory', 'Gear'], ['/learn', 'Learn'], ['/news', 'News']];

function Body({ text }) {
  const out = []; let para = [];
  const flush = () => { if (para.length) out.push(<p className="doc-p" key={out.length}>{para.join(' ')}</p>); para = []; };
  text.split('\n').forEach((raw) => {
    const t = raw.trim();
    if (!t) return flush();
    if (t.startsWith('## ')) { flush(); out.push(<h3 className="doc-h2" key={out.length}>{t.slice(3)}</h3>); }
    else if (t.startsWith('# ')) { flush(); out.push(<h2 className="doc-h1" key={out.length}>{t.slice(2)}</h2>); }
    else para.push(t);
  });
  flush();
  return out;
}

// Scrollable reader. The agreement unlocks only after the end has been seen AND enough time has passed.
function Reader({ step, done, onDone }) {
  const need = Math.ceil(words(step.content) * PER_WORD);
  const [secs, setSecs] = useState(0);
  const [seenEnd, setSeenEnd] = useState(done);
  const [agree, setAgree] = useState(done);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const end = useRef(null);

  useEffect(() => {
    if (done) return;
    supabase.rpc('begin_onboarding_read', { p_step: step.id }).then(({ error }) => { if (error) setMsg(friendly(error)); });
    const t = setInterval(() => { if (!document.hidden) setSecs((s) => s + 0.25); }, 250);
    return () => clearInterval(t);
  }, [step.id, done]);
  useEffect(() => {
    if (done || !end.current) return;
    const root = end.current.closest('.sheet-body');
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) setSeenEnd(true); }, { root, threshold: 1 });
    io.observe(end.current);
    return () => io.disconnect();
  }, [done]);

  const ready = seenEnd && secs >= need;
  async function confirm() {
    setBusy(true); setMsg('');
    const { error } = await supabase.rpc('complete_onboarding_step', { p_step: step.id });
    setBusy(false);
    if (error) { setAgree(false); return setMsg(friendly(error)); }
    onDone();
  }
  return (
    <div className="stack">
      <div className="doc"><Body text={step.content} /></div>
      <div ref={end} style={{ height: 1 }} aria-hidden="true" />
      {done ? <p className="hint">You have already confirmed this step.</p> : (
        <div className="agree">
          <label className={`item check${ready ? '' : ' locked'}`}>
            <input type="checkbox" checked={agree} disabled={!ready || busy} onChange={(e) => setAgree(e.target.checked)} />
            <span className="item-main"><strong>I have read and agree to these guidelines</strong>{!ready && <span className="hint">{seenEnd ? 'Almost there. Take a moment to finish reading.' : 'Read to the end to unlock this.'}</span>}</span>
          </label>
          {msg && <p className="msg" role="alert">{msg}</p>}
          <button className="btn" disabled={!agree || !ready || busy} onClick={confirm}>{busy ? 'Saving...' : 'Confirm'}</button>
        </div>
      )}
    </div>
  );
}

export default function Onboarding() {
  const { profile, isAdmin } = useAuth();
  const [steps, setSteps] = useState(null);
  const [done, setDone] = useState(new Set());
  const [counts, setCounts] = useState({});
  const [total, setTotal] = useState(0);
  const [msg, setMsg] = useState('');
  const [form, setForm] = useState(null);
  const [reading, setReading] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [s, p] = await Promise.all([
      supabase.from('onboarding_steps').select('*').order('position').order('created_at'),
      supabase.from('onboarding_progress').select('profile_id,step_id'),
    ]);
    if (s.error || p.error) return setMsg(friendly(s.error || p.error));
    setMsg('');
    setSteps(s.data || []);
    setDone(new Set((p.data || []).filter((x) => x.profile_id === profile.id).map((x) => x.step_id)));
    if (isAdmin) {
      const c = {};
      (p.data || []).forEach((x) => { c[x.step_id] = (c[x.step_id] || 0) + 1; });
      setCounts(c);
      const { count } = await supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('status', 'active');
      setTotal(count || 0);
    }
  }, [profile.id, isAdmin]);
  useEffect(() => { load(); }, [load]);

  async function toggle(st) {
    if (st.content) return setReading(st);
    const on = done.has(st.id);
    setDone(new Set(on ? [...done].filter((x) => x !== st.id) : [...done, st.id]));
    const { error } = on
      ? await supabase.from('onboarding_progress').delete().eq('step_id', st.id).eq('profile_id', profile.id)
      : await supabase.from('onboarding_progress').insert({ step_id: st.id, profile_id: profile.id });
    if (error) setMsg(friendly(error));
    load();
  }
  async function save(e) {
    e.preventDefault();
    const row = { title: form.title.trim(), detail: form.detail.trim() || null, content: form.content.trim() || null, link_path: form.link_path || null };
    setBusy(true); setMsg('');
    const { error } = form.id
      ? await supabase.from('onboarding_steps').update(row).eq('id', form.id)
      : await supabase.from('onboarding_steps').insert({ ...row, position: (steps?.length || 0) + 1 });
    setBusy(false);
    if (error) return setMsg(friendly(error));
    setForm(null); load();
  }
  async function remove(st) {
    if (!window.confirm(`Delete the step "${st.title}"?`)) return;
    const { error } = await supabase.from('onboarding_steps').delete().eq('id', st.id);
    if (error) return setMsg(friendly(error));
    setForm(null); load();
  }

  const n = steps ? steps.filter((s) => done.has(s.id)).length : 0;
  const fw = form ? words(form.content) : 0;
  return (
    <section className="stack-lg">
      <PageHead eyebrow="Getting started" title="Onboarding" />
      {steps && steps.length > 0 && (
        <div className="hero">
          <p className="label">Your progress</p>
          <h2>{n === steps.length ? 'All done' : `${n} of ${steps.length} done`}</h2>
          <div className="bar" role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={n}><span style={{ width: `${(n / steps.length) * 100}%` }} /></div>
        </div>
      )}
      {msg && !form && !reading && <p className="msg" role="alert">{msg}</p>}
      {steps === null && <div className="skeleton" />}
      {steps && steps.length === 0 && <p className="empty">{isAdmin ? 'No steps yet. Tap + to add the first.' : 'No steps have been set up.'}</p>}
      {steps && steps.length > 0 && (
        <div className="group">
          {steps.map((st) => (
            <div className="item pad step" key={st.id}>
              <button className={done.has(st.id) ? 'tick on' : 'tick'} role="checkbox" aria-checked={done.has(st.id)}
                aria-label={st.content ? `Read "${st.title}"` : `Mark "${st.title}" ${done.has(st.id) ? 'not done' : 'done'}`} onClick={() => toggle(st)}>{done.has(st.id) && <IconCheck />}</button>
              <span className="item-main">
                {st.content
                  ? <button className="step-open" onClick={() => setReading(st)}><strong className={done.has(st.id) ? 'struck' : ''}>{st.title}</strong><IconChevron /></button>
                  : <strong className={done.has(st.id) ? 'struck' : ''}>{st.title}</strong>}
                {st.detail && <span className="hint">{st.detail}</span>}
                {st.content && !done.has(st.id) && <span className="hint">Read it here, then confirm.</span>}
                {st.link_path && <Link className="link-btn step-link" to={st.link_path}>Open {LINKS.find((l) => l[0] === st.link_path)?.[1] || 'page'}</Link>}
                {isAdmin && <span className="hint">{counts[st.id] || 0} of {total} people done</span>}
              </span>
              {isAdmin && <button className="icon-btn" aria-label={`Edit ${st.title}`} onClick={() => { setMsg(''); setForm({ id: st.id, title: st.title, detail: st.detail || '', content: st.content || '', link_path: st.link_path || '' }); }}><IconEdit /></button>}
            </div>
          ))}
        </div>
      )}
      {isAdmin && <button className="fab" aria-label="Add step" onClick={() => { setMsg(''); setForm({ title: '', detail: '', content: '', link_path: '' }); }}><IconPlus /></button>}

      <Sheet open={!!reading} onClose={() => { setReading(null); load(); }} title={reading?.title || ''}>
        {reading && <Reader step={reading} done={done.has(reading.id)} onDone={() => { setReading(null); load(); }} />}
      </Sheet>

      <Sheet open={!!form} onClose={() => setForm(null)} title={form?.id ? 'Edit step' : 'New step'}
        actions={form?.id && <button className="icon-btn" aria-label="Delete step" onClick={() => remove(form)}><IconTrash /></button>}
        footer={<button className="btn" form="step-form" disabled={busy || !form?.title.trim()}>{busy ? 'Saving...' : 'Save'}</button>}>
        {form && (
          <form id="step-form" className="stack" onSubmit={save}>
            <label>Step<input value={form.title} maxLength={120} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Meet your team lead" /></label>
            <label>Short description (optional)<input value={form.detail} maxLength={500} onChange={(e) => setForm({ ...form, detail: e.target.value })} /></label>
            <label>Text to read (optional)
              <textarea rows={9} value={form.content} maxLength={20000} onChange={(e) => setForm({ ...form, content: e.target.value })} placeholder={'Paste the guidelines here. Start a heading with # and leave a blank line between paragraphs.'} />
              <span className="hint">{form.content.trim() ? `${fw} words. Members must read to the end and spend at least ${Math.ceil(fw * PER_WORD)} seconds before they can agree.` : 'Leave empty for a simple tick-off step.'}</span>
            </label>
            <label>Link into the app (optional)
              <select value={form.link_path} onChange={(e) => setForm({ ...form, link_path: e.target.value })}>{LINKS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            </label>
            {msg && <p className="msg" role="alert">{msg}</p>}
          </form>
        )}
      </Sheet>
    </section>
  );
}
