import { useEffect, useState, useCallback } from 'react';
import MemberCard from '../components/MemberCard';
import Avatar from '../components/Avatar';
import { supabase } from '../supabase';
import { friendly } from '../errors';
import { IconPlus, IconTrash } from '../components/icons';

const svc = (nos) => (nos.length ? `Service${nos.length > 1 ? 's' : ''} ${nos.join(' & ')}` : '');

export default function Roster({ event, canManage, meId }) {
  const [rows, setRows] = useState(null);
  const [people, setPeople] = useState([]);
  const [add, setAdd] = useState(null); // { profile_id, nos, position }
  const [skillsBy, setSkillsBy] = useState({});
  const [ask, setAsk] = useState(null); // { id, note }
  const [exc, setExc] = useState(null); // { id, reason, by }
  const [isAdmin, setIsAdmin] = useState(false);
  const [who, setWho] = useState(null);
  const [teams, setTeams] = useState([]);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const upcoming = new Date(event.starts_at) > new Date();
  const sessions = event.sessions || [];

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('roster_assignments')
      .select('id,profile_id,session_nos,position,created_by,profile:profile_id(full_name,avatar_path),cover:cover_requests(id,status,note),excuse:excuse_requests(id,status,reason,decision_note)')
      .eq('event_id', event.id);
    if (error) return setMsg(friendly(error));
    setMsg('');
    setRows((data || []).sort((a, b) => (a.session_nos[0] || 0) - (b.session_nos[0] || 0) || (a.profile?.full_name || '').localeCompare(b.profile?.full_name || '')));
  }, [event.id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!people.length) return;
    supabase.from('member_skills').select('profile_id,level,param:param_id(name)').gte('level', 2).then(({ data }) => {
      const by = {};
      for (const r of [...(data || [])].sort((a, b) => b.level - a.level)) by[r.profile_id] = [...(by[r.profile_id] || []), r.param?.name].filter(Boolean);
      setSkillsBy(Object.fromEntries(Object.entries(by).map(([k, v]) => [k, v.slice(0, 3).join(' · ')])));
    });
  }, [people.length]);

  async function openAdd() {
    if (!people.length) {
      const { data: me } = await supabase.from('profiles').select('role').eq('id', meId).maybeSingle();
      const admin = ['hod', 'assistant_hod'].includes(me?.role);
      setIsAdmin(admin);
      if (admin) {
        const [{ data: pp }, { data: tt }] = await Promise.all([
          supabase.from('profiles').select('id,full_name').eq('status', 'active').order('full_name'),
          supabase.from('teams').select('id,name').order('name'),
        ]);
        setPeople(pp || []); setTeams(tt || []);
      } else {
        const { data: led } = await supabase.from('team_members').select('team_id').eq('profile_id', meId).eq('is_lead', true);
        const ids = (led || []).map((x) => x.team_id);
        const { data: mm } = ids.length ? await supabase.from('team_members').select('profile:profile_id(id,full_name,status)').in('team_id', ids) : { data: [] };
        const seen = new Map();
        (mm || []).forEach((x) => { if (x.profile?.status === 'active') seen.set(x.profile.id, x.profile); });
        setPeople([...seen.values()].sort((a, b) => a.full_name.localeCompare(b.full_name)));
      }
    }
    setAdd({ ids: [], teamIds: [], nos: [], position: '' });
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
    const ok = await run(async () => {
      if (add.teamIds.length) {
        const r = await supabase.rpc('assign_teams', { p_event: event.id, p_teams: add.teamIds, p_nos: add.nos, p_position: add.position || null });
        if (r.error) return r;
      }
      if (add.ids.length) return supabase.from('roster_assignments').insert(add.ids.map((id) => ({ event_id: event.id, profile_id: id, session_nos: add.nos, position: add.position })));
      return { error: null };
    });
    if (ok) setAdd(null);
  };
  const pick = (k, id) => setAdd({ ...add, [k]: add[k].includes(id) ? add[k].filter((x) => x !== id) : [...add[k], id] });
  const sendExcuse = async (e) => {
    e.preventDefault();
    const ok = await run(() => supabase.rpc('request_excuse', { p_assignment: exc.id, p_reason: exc.reason }));
    if (ok) setExc(null);
  };
  const openExcuse = async (id) => {
    const { data } = await supabase.rpc('excuse_deadline', { p_assignment: id });
    setExc({ id, reason: '', by: data });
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
            const ex = (r.excuse || []).find((x) => x.status === 'pending' || x.status === 'approved') || null;
            const canDecide = r.created_by === meId || isAdmin || canManage;
            return (
              <div className="item static pad wrapact" key={r.id}>
                <Avatar id={r.profile_id} name={r.profile?.full_name} path={r.profile?.avatar_path} me={mine} />
                <span className="item-main">
                  <button type="button" className="name-btn" onClick={() => setWho({ id: r.profile_id, name: r.profile?.full_name, avatar_path: r.profile?.avatar_path })}><strong>{r.profile?.full_name}{mine && ' (you)'}</strong></button>
                  <span className="hint">{[svc(r.session_nos), r.position].filter(Boolean).join(' · ') || 'Serving'}</span>
                  {ex && <span className="hint"><span className="badge soft">{ex.status === 'approved' ? 'Excused' : 'Excuse pending'}</span> {ex.reason}</span>}
                  {open && <span className="hint"><span className="badge">Needs cover</span>{open.note ? ` ${open.note}` : ''}</span>}
                </span>
                <span className="item-actions">
                {upcoming && mine && !open && !ex && <button className="link-btn" onClick={() => openExcuse(r.id)}>Ask to be excused</button>}
                {upcoming && mine && ex?.status === 'pending' && <button className="link-btn" disabled={busy} onClick={() => run(() => supabase.rpc('cancel_excuse', { p_request: ex.id }))}>Withdraw excuse</button>}
                {upcoming && !mine && ex?.status === 'pending' && canDecide && <><button className="btn sm" disabled={busy} onClick={() => run(() => supabase.rpc('decide_excuse', { p_request: ex.id, p_approve: true }))}>Approve excuse</button><button className="link-btn" disabled={busy} onClick={() => run(() => supabase.rpc('decide_excuse', { p_request: ex.id, p_approve: false }))}>Decline</button></>}
                {upcoming && mine && !open && !ex && <button className="link-btn" onClick={() => setAsk({ id: r.id, note: '' })}>Swap with someone</button>}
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

      {exc && (
        <form className="card stack" onSubmit={sendExcuse}>
          <label>Why can you not make it?<input value={exc.reason} maxLength={300} required minLength={3} onChange={(e) => setExc({ ...exc, reason: e.target.value })} placeholder="Travelling, exam, sick" /></label>
          <p className="hint">{exc.by ? `Ask before ${new Date(exc.by).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}. ` : ''}The person who assigned you, or the HOD, approves it.</p>
          <div className="row-actions">
            <button className="btn sm" disabled={busy || exc.reason.trim().length < 3}>Send request</button>
            <button type="button" className="link-btn" onClick={() => setExc(null)}>Never mind</button>
          </div>
        </form>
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
          {isAdmin && teams.length > 0 && (
            <div>
              <p className="label">Whole teams</p>
              <div className="chips">{teams.map((t) => <button type="button" key={t.id} aria-pressed={add.teamIds.includes(t.id)} className={add.teamIds.includes(t.id) ? 'pill on' : 'pill'} onClick={() => pick('teamIds', t.id)}>{t.name}</button>)}</div>
            </div>
          )}
          <div>
            <p className="label">{isAdmin ? 'People' : 'People on your teams'}</p>
            <div className="chips">{people.filter((p) => !onRoster.has(p.id)).map((p) => <button type="button" key={p.id} aria-pressed={add.ids.includes(p.id)} className={add.ids.includes(p.id) ? 'pill on' : 'pill'} onClick={() => pick('ids', p.id)}>{p.full_name}{skillsBy[p.id] && <small className="pill-sub">{skillsBy[p.id]}</small>}</button>)}</div>
            {people.length === 0 && <p className="hint">You can only assign members of teams you lead.</p>}
          </div>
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
            <button className="btn sm" disabled={busy || (add.ids.length + add.teamIds.length === 0) || (sessions.length > 0 && add.nos.length === 0)}>Add to roster</button>
            <button type="button" className="link-btn" onClick={() => setAdd(null)}>Cancel</button>
          </div>
        </form>
      )}
      {msg && <p className="msg" role="alert">{msg}</p>}
      <MemberCard person={who} onClose={() => setWho(null)} />
      {rows && !mineHere && !canManage && rows.length > 0 && null}
    </div>
  );
}
