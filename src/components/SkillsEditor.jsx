import { useEffect, useState } from 'react';
import { supabase } from '../supabase';
import { friendly } from '../errors';
import SkillPicker from './SkillPicker';

// "My skills" in the account sheet. A question added after someone signed up has no answer yet and shows as New.
export default function SkillsEditor() {
  const [params, setParams] = useState(null);
  const [value, setValue] = useState({});
  const [saved, setSaved] = useState({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    (async () => {
      const [p, m] = await Promise.all([
        supabase.from('skill_params').select('id,name').eq('active', true).order('position').order('name'),
        supabase.from('member_skills').select('param_id,level'),
      ]);
      if (p.error || m.error) return;
      const mine = Object.fromEntries((m.data || []).map((r) => [r.param_id, r.level]));
      setParams(p.data || []); setValue(mine); setSaved(mine);
    })();
  }, []);

  if (!params || params.length === 0) return null;
  const open = params.filter((p) => saved[p.id] === undefined).length;
  const changed = JSON.stringify(value) !== JSON.stringify(saved);

  async function save() {
    setBusy(true); setMsg('');
    const { error } = await supabase.rpc('save_my_skills', { p_answers: value });
    setBusy(false);
    if (error) return setMsg(friendly(error));
    setSaved(value); setMsg('Saved.');
  }
  return (
    <div className="stack">
      <div className="between"><strong>My skills</strong>{open > 0 && <span className="badge warn">{open} to answer</span>}</div>
      <p className="hint">Tell the team where you are strong. Leads use this when rostering.</p>
      <SkillPicker params={params} value={value} onChange={setValue} flagNew />
      {msg && <p className={msg === 'Saved.' ? 'msg ok' : 'msg'} role="status">{msg}</p>}
      <button className="btn" onClick={save} disabled={busy || !changed}>{busy ? 'Saving...' : 'Save skills'}</button>
    </div>
  );
}
