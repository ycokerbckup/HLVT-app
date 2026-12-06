import { useEffect, useState, useCallback } from 'react';
import { supabase } from '../supabase';
import { friendly } from '../errors';
import { IconPlus, IconTrash } from '../components/icons';

const initialsOf = (n) => (n || '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
const svc = (nos) => (nos.length ? `Service${nos.length > 1 ? 's' : ''} ${nos.join(' & ')}` : '');

export default function Roster({ event, canManage, meId }) {
  const [rows, setRows] = useState(null);
  const [people, setPeople] = useState([]);
  const [add, setAdd] = useState(null); // { profile_id, nos, position }
  const [ask, setAsk] = useState(null); // { id, note }
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const upcoming = new Date(event.starts_at) > new Date();
  const sessions = event.sessions || [];

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('roster_assignments')
      .select('id,profile_id,session_nos,position,profile:profile_id(full_name),cover:cover_requests(id,status,note)')
      .eq('event_id', event.id);
    if (error) return setMsg(friendly(error));
    setMsg('');
    setRows((data || []).sort((a, b) => (a.session_nos[0] || 0) - (b.session_nos[0] || 0) || (a.profile?.full_name || '').localeCompare(b.profile?.full_name || '')));
  }, [event.id]);
  useEffect(() => { load(); }, [load]);

  async function openAdd() {
    if (!people.length) {
      const { data } = await supabase.from('profiles').select('id,full_name').eq('status', 'active').order('full_name');
      setPeople(data || []);
    }
    setAdd({ profile_id: '', nos: [], position: '' });
  }
  const run = async (fn) => {
    setBusy(true);
    const { error } = await fn();
    setBusy(false);
    if (error) { setMsg(friendly(error)); return false; }
    setMsg('');
    await load();
    return true;
  };
  const save = async (e) => {
    e.preventDefault();
    const ok = await run(() => supabase.from('roster_assignments').insert({ event_id: event.id, profile_id: add.profile_id, session_nos: add.nos, position: add.position }));
    if (ok) setAdd(null);
  };
  const toggleNo = (n) => setAdd({ ...add, nos: add.nos.includes(n) ? add.nos.filter((x) => x !== n) : [...add.nos, n].sort() });
  const sendAsk = async (e) => {
    e.preventDefault();
    const ok = await run(() => supabase.rpc('request_cover', { p_assignment: ask.id, p_note: ask.note }));
    if (ok) setAsk(null);
  };

  const onRoster = new Set((rows || []).map((r) => r.profile_id));
  const mineHere = (rows || []).some((r) => r.profile_id === meId);

  return (
    <div className="stack">
      <div className="section-title">
        <p className="label">Roster{rows ? ` · ${rows.length}` : ''}</p>
        {canManage && !add && <button className="link-btn" onClick={openAdd}><IconPlus /> Add person</button>}
      </div>

      {rows === null && <div className="skeleton" />}
      {rows && rows.length === 0 && !add && <p className="hint">{canManage ? 'Nobody rostered yet.' : 'The roster has not been set yet.'}</p>}

      {rows && rows.length > 0 && (
        <div className="group">
          {rows.map((r) => {
            const mine = r.profile_id === meId;
            const open = (r.cover || []).find((c) => c.status === 'open');
            return (
              <div className="item static pad wrapact" key={r.id}>
                <span className={mine ? 'initials me' : 'initials'} aria-hidden="true">{initialsOf(r.profile?.full_name)}</span>
                <span className="item-main">
                  <strong>{r.profile?.full_name}{mine && ' (you)'}</strong>
                  <span className="hint">{[svc(r.session_nos), r.position].filter(Boolean).join(' · ') || 'Serving'}</span>
                  {open && <span className="hint"><span className="badge">Needs cover</span>{open.note ? ` ${open.note}` : ''}</span>}
                </span>
                <span className="item-actions">
                {upcoming && mine && !open && <button className="link-btn" onClick={() => setAsk({ id: r.id, note: '' })}>Can't make it</button>}
                {upcoming && open && mine && <button className="link-btn" disabled={busy} onClick={() => run(() => supabase.rpc('cancel_cover', { p_request: open.id }))}>Cancel</button>}
                {upcoming && open && !mine && <button className="btn sm" disabled={busy} onClick={() => run(() => supabase.rpc('accept_cover', { p_request: open.id }))}>Take over</button>}
                {canManage && !open && (
                  <button className="icon-btn danger" aria-label={`Remove ${r.profile?.full_name}`} onClick={() => window.confirm(`Remove ${r.profile?.full_name} from this roster?`) && run(() => supabase.from('roster_assignments').delete().eq('id', r.id))}><IconTrash /></button>
                )}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {ask && (
        <form className="card stack" onSubmit={sendAsk}>
          <label>Reason (optional)<input value={ask.note} maxLength={300} onChange={(e) => setAsk({ ...ask, note: e.target.value })} placeholder="Travelling that weekend" /></label>
          <div className="row-actions">
            <button className="btn sm" disabled={busy}>Ask for cover</button>
            <button type="button" className="link-btn" onClick={() => setAsk(null)}>Never mind</button>
          </div>
          <p className="hint">Admins and team leads are told, and anyone can take over from the Home page.</p>
        </form>
      )}

      {add && (
        <form className="card stack" onSubmit={save}>
          <label>Person
            <select value={add.profile_id} onChange={(e) => setAdd({ ...add, profile_id: e.target.value })} required>
              <option value="">Choose...</option>
              {people.filter((p) => !onRoster.has(p.id)).map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
            </select>
          </label>
          {sessions.length > 0 && (
            <div>
              <p className="label">Serving</p>
              <div className="chips">
                {sessions.length >= 4 && [[1, 2], [3, 4]].map((pair) => (
                  <button type="button" key={pair.join()} className={add.nos.join() === pair.join() ? 'pill on' : 'pill'} onClick={() => setAdd({ ...add, nos: pair })}>{pair.join(' & ')}</button>
                ))}
                {sessions.map((s) => (
                  <button type="button" key={s.no} aria-pressed={add.nos.includes(s.no)} className={add.nos.includes(s.no) ? 'pill on' : 'pill'} onClick={() => toggleNo(s.no)}>{s.label}</button>
                ))}
              </div>
            </div>
          )}
          <label>Position (optional)<input value={add.position} maxLength={60} onChange={(e) => setAdd({ ...add, position: e.target.value })} placeholder="Camera 2, Director, Graphics" /></label>
          <div className="row-actions">
            <button className="btn sm" disabled={busy || !add.profile_id || (sessions.length > 0 && add.nos.length === 0)}>Add to roster</button>
            <button type="button" className="link-btn" onClick={() => setAdd(null)}>Cancel</button>
          </div>
        </form>
      )}
      {msg && <p className="msg" role="alert">{msg}</p>}
      {rows && !mineHere && !canManage && rows.length > 0 && null}
    </div>
  );
}
