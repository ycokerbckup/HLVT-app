import MemberCard from '../components/MemberCard';
import { useEffect, useState, useCallback } from 'react';
import { supabase } from '../supabase';
import { friendly } from '../errors';
import { IconTrash } from '../components/icons';
import PageHead from '../components/PageHead';
import ManageTabs from '../components/ManageTabs';

export default function Teams() {
  const [teams, setTeams] = useState([]);
  const [people, setPeople] = useState([]);
  const [name, setName] = useState('');
  const [who, setWho] = useState(null);
  const [msg, setMsg] = useState('');
  const [pick, setPick] = useState({});

  const load = useCallback(async () => {
    const [t, p] = await Promise.all([
      supabase.from('teams').select('id,name,team_members(profile_id,is_lead,p:profile_id(full_name,role))').order('name'),
      supabase.from('profiles').select('id,full_name,role').eq('status', 'active').neq('role', 'assimilation_member').order('full_name'),
    ]);
    if (t.error || p.error) return setMsg(friendly(t.error || p.error));
    setMsg(''); setTeams(t.data); setPeople(p.data);
  }, []);
  useEffect(() => { load(); }, [load]);

  async function run(promise) {
    const { error } = await promise;
    if (error) return setMsg(friendly(error));
    load();
  }
  async function createTeam(e) {
    e.preventDefault();
    if (!name.trim()) return;
    await run(supabase.from('teams').insert({ name: name.trim() }));
    setName('');
  }
  async function setLead(team, m, lead) {
    await run(supabase.from('team_members').update({ is_lead: lead }).eq('team_id', team.id).eq('profile_id', m.profile_id));
    if (lead && m.p?.role === 'member') await run(supabase.from('profiles').update({ role: 'team_lead' }).eq('id', m.profile_id));
  }

  return (
    <section className="stack-lg">
      <PageHead title="Teams" />
      <ManageTabs />
      <form className="add-row" onSubmit={createTeam}>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="New team name" aria-label="New team name" style={{ margin: 0 }} />
        <button className="btn sm" disabled={!name.trim()}>Create</button>
      </form>
      {msg && <p className="msg" role="alert">{msg}</p>}
      {teams.length === 0 && <p className="empty">No teams yet. Name the first one above.</p>}
      {teams.map((t) => {
        const inTeam = new Set(t.team_members.map((m) => m.profile_id));
        return (
          <div className="card stack" key={t.id}>
            <h2>{t.name}</h2>
            {t.team_members.length === 0 && <p className="hint">No members yet.</p>}
            {t.team_members.length > 0 && (
              <div className="list">
                {t.team_members.map((m) => (
                  <div className="list-row" key={m.profile_id}>
                    <span className="grow"><button type="button" className="name-btn" onClick={() => setWho({ id: m.profile_id, name: m.p?.full_name })}>{m.p?.full_name}</button>{m.is_lead && <span className="badge inline-chip">Lead</span>}</span>
                    <button className="link-btn" onClick={() => setLead(t, m, !m.is_lead)}>{m.is_lead ? 'Remove lead' : 'Make lead'}</button>
                    <button className="icon-btn danger" aria-label={`Remove ${m.p?.full_name}`} onClick={() => run(supabase.from('team_members').delete().eq('team_id', t.id).eq('profile_id', m.profile_id))}><IconTrash /></button>
                  </div>
                ))}
              </div>
            )}
            <div className="add-row">
              <select value={pick[t.id] || ''} onChange={(e) => setPick({ ...pick, [t.id]: e.target.value })} aria-label={`Add a member to ${t.name}`}>
                <option value="">Add a member...</option>
                {people.filter((p) => !inTeam.has(p.id)).map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
              </select>
              <button className="btn sm" disabled={!pick[t.id]} onClick={async () => {
                await run(supabase.from('team_members').insert({ team_id: t.id, profile_id: pick[t.id] }));
                setPick({ ...pick, [t.id]: '' });
              }}>Add</button>
            </div>
          </div>
        );
      })}
      <MemberCard person={who} onClose={() => setWho(null)} canPardon />
    </section>
  );
}
