import { useEffect, useState, useCallback } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../auth';
import { supabase } from '../supabase';
import { friendly } from '../errors';
import PageHead from '../components/PageHead';

export default function Skills() {
  const { isAdmin } = useAuth();
  const [rows, setRows] = useState(null);
  const [draft, setDraft] = useState({});
  const [fresh, setFresh] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('skill_params').select('id,name,active').order('position').order('name');
    if (error) return setMsg(friendly(error));
    setRows(data || []); setDraft({});
  }, []);
  useEffect(() => { load(); }, [load]);
  if (!isAdmin) return <Navigate to="/more" replace />;

  async function save(id, name, active) {
    setBusy(true); setMsg('');
    const { error } = await supabase.rpc('upsert_skill_param', { p_id: id, p_name: name, p_active: active });
    setBusy(false);
    if (error) return setMsg(friendly(error));
    if (!id) setFresh('');
    load();
  }
  return (
    <section className="stack-lg">
      <PageHead title="Skills" />
      <p className="hint">These questions appear on the sign-up form and in every member's profile. A new question shows as open for people who already answered the rest.</p>
      {msg && <p className="msg" role="alert">{msg}</p>}
      <div className="card stack">
        <label>New skill<input value={fresh} maxLength={40} onChange={(e) => setFresh(e.target.value)} placeholder="e.g. Close-up" /></label>
        <button className="btn" disabled={busy || fresh.trim().length < 2} onClick={() => save(null, fresh, true)}>Add skill</button>
      </div>
      {rows === null && !msg && <div className="skeleton" />}
      {rows && rows.length === 0 && <p className="empty">No skills yet.</p>}
      {rows && rows.map((r) => {
        const name = draft[r.id] ?? r.name;
        return (
          <div key={r.id} className="card stack">
            <label>{r.active ? 'Skill' : 'Archived skill'}<input value={name} maxLength={40} onChange={(e) => setDraft({ ...draft, [r.id]: e.target.value })} /></label>
            <div className="row-actions">
              <button className="btn sm" disabled={busy || name.trim() === r.name || name.trim().length < 2} onClick={() => save(r.id, name, r.active)}>Save name</button>
              <button className="btn ghost sm" disabled={busy} onClick={() => save(r.id, r.name, !r.active)}>{r.active ? 'Archive' : 'Restore'}</button>
            </div>
          </div>
        );
      })}
    </section>
  );
}
