import { useEffect, useState, useCallback } from 'react';
import { supabase } from '../supabase';
import { friendly } from '../errors';
import { ROLE_LABEL } from '../auth';
import PageHead from '../components/PageHead';
import ManageTabs from '../components/ManageTabs';
import Sheet from '../components/Sheet';
import Avatar from '../components/Avatar';
import MemberCard from '../components/MemberCard';

const todayIso = () => new Date().toISOString().slice(0, 10);

const PAGE = 20;

export default function Approvals() {
  const [tab, setTab] = useState('pending');
  const [who, setWho] = useState(null);
  const [rows, setRows] = useState([]);
  const [page, setPage] = useState(0);
  const [more, setMore] = useState(false);
  const [from, setFrom] = useState('');
  const [msg, setMsg] = useState('');
  const [away, setAway] = useState({});
  const [una, setUna] = useState(null);
  const [jd, setJd] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    let q = supabase.from('profiles').select('*').order('created_at', { ascending: false }).range(page * PAGE, page * PAGE + PAGE);
    q = tab === 'pending' ? q.eq('status', 'pending') : q.neq('status', 'pending');
    if (from) q = q.gte('created_at', new Date(`${from}T00:00:00`).toISOString());
    const { data, error } = await q;
    if (error) return setMsg(friendly(error));
    setMsg(''); setMore(data.length > PAGE); setRows(data.slice(0, PAGE));
    const u = await supabase.from('member_unavailability').select('profile_id,starts_on,ends_on').or(`ends_on.is.null,ends_on.gte.${todayIso()}`);
    setAway(Object.fromEntries((u.data || []).map((x) => [x.profile_id, x])));
  }, [tab, page, from]);
  useEffect(() => { load(); }, [load]);

  async function update(id, patch) {
    const { error } = await supabase.from('profiles').update(patch).eq('id', id);
    if (error) return setMsg(friendly(error));
    load();
  }

  async function markAway(e) {
    e.preventDefault();
    setBusy(true); setMsg('');
    const { error } = await supabase.rpc('set_unavailable', { p_profile: una.id, p_from: una.from, p_to: una.to || null, p_note: una.note.trim() || null });
    setBusy(false);
    if (error) return setMsg(friendly(error));
    setUna(null); load();
  }
  async function saveJoin(e) {
    e.preventDefault();
    setBusy(true); setMsg('');
    const { error } = await supabase.rpc('admin_set_join_date', { p_profile: jd.id, p_date: jd.date });
    setBusy(false);
    if (error) return setMsg(friendly(error));
    setJd(null); load();
  }
  async function back(id) {
    const { error } = await supabase.rpc('end_unavailable', { p_profile: id });
    if (error) return setMsg(friendly(error));
    load();
  }

  return (
    <section className="stack-lg">
      <PageHead title="People" />
      <ManageTabs />
      <div className="tabs">
        {['pending', 'all'].map((t) => (
          <button key={t} className={tab === t ? 'tab on' : 'tab'} onClick={() => { setTab(t); setPage(0); }}>
            {t === 'pending' ? 'Awaiting approval' : 'Members'}
          </button>
        ))}
      </div>
      {msg && !una && !jd && <p className="msg" role="alert">{msg}</p>}
      {rows.length === 0 && <p className="empty">{tab === 'pending' ? 'Nobody is waiting for approval.' : 'No members yet.'}</p>}
      {rows.length > 0 && (
        <div className="group">
          {rows.map((r) => (
            <div className="item static pad wrapact" key={r.id}>
              <Avatar id={r.id} name={r.full_name} path={r.avatar_path} />
              <span className="item-main">
                {tab === 'all' && r.status !== 'pending' ? <button type="button" className="name-btn" onClick={() => setWho({ id: r.id, name: r.full_name, avatar_path: r.avatar_path })}><strong>{r.full_name || 'No name'}</strong></button> : <strong>{r.full_name || 'No name'}</strong>}
                <span className="hint">{r.email}{r.phone ? ` · ${r.phone}` : ''}</span>
                {r.status !== 'pending' ? (
                  <select className="role-select" aria-label={`Role for ${r.full_name}`} value={r.role} onChange={(e) => update(r.id, { role: e.target.value })}>
                    {Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                ) : <span className="hint">{ROLE_LABEL[r.role]}</span>}
                {away[r.id] && <span className="badge soft">Unavailable{away[r.id].ends_on ? ` until ${new Date(away[r.id].ends_on + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : ''}</span>}
              </span>
              <span className="item-actions">
              {r.status === 'active' && <button className="link-btn" onClick={() => { setMsg(''); setJd({ id: r.id, name: r.full_name, date: r.joined_at ? r.joined_at.slice(0, 10) : '' }); }}>Join date</button>}
              {r.status === 'active' && (away[r.id]
                ? <button className="link-btn" onClick={() => back(r.id)}>Available again</button>
                : <button className="link-btn" onClick={() => { setMsg(''); setUna({ id: r.id, name: r.full_name, from: todayIso(), to: '', note: '' }); }}>Unavailable</button>)}
              {r.status === 'pending' && <button className="btn sm" onClick={() => update(r.id, { status: 'active' })}>Approve</button>}
              {r.status === 'active' && r.role === 'assimilation_member' && <button className="btn sm" onClick={() => update(r.id, { role: 'member' })}>Promote</button>}
              {r.status === 'active' && r.role !== 'assimilation_member' && <button className="link-btn" onClick={() => setWho({ id: r.id, name: r.full_name, avatar_path: r.avatar_path })}>Hold</button>}
              </span>
              {r.status === 'suspended' && <><span className="badge soft">On hold</span><button className="link-btn" onClick={() => setWho({ id: r.id, name: r.full_name, avatar_path: r.avatar_path })}>Restore</button></>}
            </div>
          ))}
        </div>
      )}
      {(page > 0 || more) && (
        <div className="pager">
          <button className="link-btn" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
          <button className="link-btn" disabled={!more} onClick={() => setPage(page + 1)}>Next</button>
        </div>
      )}
      <Sheet open={!!jd} onClose={() => setJd(null)} title="Join date" footer={<button className="btn" form="jd-form" disabled={busy || !jd?.date}>{busy ? 'Saving...' : 'Save'}</button>}>
        {jd && (
          <form id="jd-form" className="stack" onSubmit={saveJoin}>
            <p className="hint">{jd.name}'s dues and membership milestones count from this date.</p>
            <label>Joined the department<input type="date" value={jd.date} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setJd({ ...jd, date: e.target.value })} /></label>
            {msg && <p className="msg" role="alert">{msg}</p>}
          </form>
        )}
      </Sheet>
      <Sheet open={!!una} onClose={() => setUna(null)} title="Mark unavailable" footer={<button className="btn" form="una-form" disabled={busy}>{busy ? 'Saving...' : 'Save'}</button>}>
        {una && (
          <form id="una-form" className="stack" onSubmit={markAway}>
            <p className="hint">{una.name} is skipped for rosters and attendance, and dues are paused for months they are away the whole time.</p>
            <label>From<input type="date" value={una.from} onChange={(e) => setUna({ ...una, from: e.target.value })} required /></label>
            <label>Until (leave empty if not known)<input type="date" value={una.to} min={una.from} onChange={(e) => setUna({ ...una, to: e.target.value })} /></label>
            <label>Note (optional)<input value={una.note} maxLength={200} onChange={(e) => setUna({ ...una, note: e.target.value })} /></label>
            {msg && <p className="msg" role="alert">{msg}</p>}
          </form>
        )}
      </Sheet>
      <MemberCard person={who} onClose={() => setWho(null)} canPardon />
    </section>
  );
}
