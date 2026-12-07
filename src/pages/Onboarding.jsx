import { useEffect, useState, useCallback } from 'react';
import { useAuth } from '../auth';
import { supabase } from '../supabase';
import { friendly } from '../errors';
import PageHead from '../components/PageHead';
import Sheet from '../components/Sheet';
import { IconPlus, IconEdit, IconTrash, IconCheck } from '../components/icons';

export default function Onboarding() {
  const { profile, isAdmin } = useAuth();
  const [steps, setSteps] = useState(null);
  const [done, setDone] = useState(new Set());
  const [counts, setCounts] = useState({});
  const [total, setTotal] = useState(0);
  const [msg, setMsg] = useState('');
  const [form, setForm] = useState(null);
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
    const row = { title: form.title.trim(), detail: form.detail.trim() || null };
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
      {msg && !form && <p className="msg" role="alert">{msg}</p>}
      {steps === null && <div className="skeleton" />}
      {steps && steps.length === 0 && <p className="empty">{isAdmin ? 'No steps yet. Tap + to add the first.' : 'No steps have been set up.'}</p>}
      {steps && steps.length > 0 && (
        <div className="group">
          {steps.map((st) => (
            <div className="item pad step" key={st.id}>
              <button className={done.has(st.id) ? 'tick on' : 'tick'} role="checkbox" aria-checked={done.has(st.id)} aria-label={`Mark "${st.title}" ${done.has(st.id) ? 'not done' : 'done'}`} onClick={() => toggle(st)}>{done.has(st.id) && <IconCheck />}</button>
              <span className="item-main">
                <strong className={done.has(st.id) ? 'struck' : ''}>{st.title}</strong>
                {st.detail && <span className="hint">{st.detail}</span>}
                {isAdmin && <span className="hint">{counts[st.id] || 0} of {total} people done</span>}
              </span>
              {isAdmin && <button className="icon-btn" aria-label={`Edit ${st.title}`} onClick={() => { setMsg(''); setForm({ id: st.id, title: st.title, detail: st.detail || '' }); }}><IconEdit /></button>}
            </div>
          ))}
        </div>
      )}
      {isAdmin && <button className="fab" aria-label="Add step" onClick={() => { setMsg(''); setForm({ title: '', detail: '' }); }}><IconPlus /></button>}

      <Sheet open={!!form} onClose={() => setForm(null)} title={form?.id ? 'Edit step' : 'New step'}
        actions={form?.id && <button className="icon-btn" aria-label="Delete step" onClick={() => remove(form)}><IconTrash /></button>}
        footer={<button className="btn" form="step-form" disabled={busy || !form?.title.trim()}>{busy ? 'Saving...' : 'Save'}</button>}>
        {form && (
          <form id="step-form" className="stack" onSubmit={save}>
            <label>Step<input value={form.title} maxLength={120} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Meet your team lead" /></label>
            <label>Details (optional)<textarea rows={3} value={form.detail} maxLength={500} onChange={(e) => setForm({ ...form, detail: e.target.value })} /></label>
            {msg && <p className="msg" role="alert">{msg}</p>}
          </form>
        )}
      </Sheet>
    </section>
  );
}
