import { useEffect, useState, useCallback, useMemo } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../auth';
import { useDuesEnabled } from '../lib/features';
import DuesSoon from '../components/DuesSoon';
import { supabase } from '../supabase';
import { friendly } from '../errors';
import PageHead from '../components/PageHead';
import Sheet from '../components/Sheet';
import Switch from '../components/Switch';
import { IconGear } from '../components/icons';
import DuesChart, { mshort, monthLabel } from '../components/DuesChart';

const naira = (k) => new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 }).format((k || 0) / 100);
const iso = (d) => d.toISOString().slice(0, 10);
const monthStart = (d) => new Date(Date.UTC(d.getFullYear(), d.getMonth(), 1));
const endOf = (m) => { const d = new Date(m + 'T12:00:00'); return iso(new Date(Date.UTC(d.getFullYear(), d.getMonth() + 1, 0))); };

function DuesTracker() {
  const { profile } = useAuth();
  const isHod = true; // treasurer, HOD and assistant HOD can all configure dues
  const [ex, setEx] = useState(null); // { roles, waivers, people, pick:'', month:'', reason:'' }
  const [month, setMonth] = useState('all');
  const [rows, setRows] = useState([]);
  const [months, setMonths] = useState([]);
  const [set, setSet] = useState(null);
  const [cur, setCur] = useState(null);
  const [q, setQ] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const now = new Date();
    const to = iso(new Date(Date.UTC(now.getFullYear(), now.getMonth() + 1, 0)));
    const floor = iso(new Date(Date.UTC(now.getFullYear(), now.getMonth() - 35, 1)));
    const st = await supabase.from('dues_settings').select('member_kobo,leader_kobo,start_month,exempt_roles').single();
    if (st.error) return setMsg(friendly(st.error));
    const start = String(st.data.start_month);
    const first = start > floor ? start : floor;
const from = first > to ? iso(monthStart(now)) : first;
setCur(st.data);
    const [r, m] = await Promise.all([
      supabase.rpc('dues_report', month === 'all' ? { p_from: from, p_to: to } : { p_from: month, p_to: endOf(month) }),
      supabase.rpc('dues_by_month', { p_from: from, p_to: to }),
    ]);
    const err = r.error || m.error;
    if (err) return setMsg(friendly(err));
    setMsg(''); setRows(r.data || []); setMonths(m.data || []); setCur(st.data);
  }, [month]);
  useEffect(() => { load(); }, [load]);

  const shown = month === 'all' ? months : months.filter((m) => m.month === month);
  const tot = useMemo(() => shown.reduce((a, m) => ({ got: a.got + Number(m.paid_kobo), exp: a.exp + Number(m.paid_kobo) + Number(m.owing_kobo) }), { got: 0, exp: 0 }), [shown]);
  const owing = rows.filter((r) => r.owing > 0 && r.full_name.toLowerCase().includes(q.toLowerCase())).sort((a, b) => Number(b.owing_kobo) - Number(a.owing_kobo));
  const peopleOwing = rows.filter((r) => r.owing > 0).length;
  const pct = tot.exp ? Math.round((tot.got / tot.exp) * 100) : 0;

  async function save(e) {
    e.preventDefault();
    setBusy(true); setMsg('');
    const { error } = await supabase.rpc('set_dues', { p_member: Math.round(Number(set.member) * 100), p_leader: Math.round(Number(set.leader) * 100), p_start: set.start + '-01' });
    setBusy(false);
    if (error) return setMsg(friendly(error));
    setSet(null); load();
  }

  const ROLES = [['assimilation_member', 'Assimilation members'], ['member', 'Members'], ['team_lead', 'Team leads'], ['assistant_hod', 'Assistant HOD'], ['hod', 'HOD']];
  async function openEx() {
    setMsg('');
    const [w, p] = await Promise.all([
      supabase.from('dues_waivers').select('id,month,reason,profile:profile_id(full_name)').order('created_at', { ascending: false }),
      supabase.from('profiles').select('id,full_name').in('status', ['active', 'suspended']).order('full_name'),
    ]);
    setEx({ roles: cur?.exempt_roles || [], waivers: w.data || [], people: p.data || [], pick: '', month: '', reason: '' });
  }
  async function toggleRole(key) {
    const roles = ex.roles.includes(key) ? ex.roles.filter((r) => r !== key) : [...ex.roles, key];
    const { error } = await supabase.rpc('set_dues_exempt_roles', { p_roles: roles });
    if (error) return setMsg(friendly(error));
    setMsg(''); setEx({ ...ex, roles }); load();
  }
  async function spare(e) {
    e.preventDefault();
    const { error } = await supabase.rpc('waive_dues', { p_profile: ex.pick, p_month: ex.month ? ex.month + '-01' : null, p_reason: ex.reason });
    if (error) return setMsg(friendly(error));
    openEx(); load();
  }
  async function unspare(id) {
    const { error } = await supabase.rpc('unwaive_dues', { p_waiver: id });
    if (error) return setMsg(friendly(error));
    openEx(); load();
  }

  return (
    <section className="stack-lg">
      <PageHead title="Dues" action={isHod && cur && <button className="icon-btn" aria-label="Dues rates" onClick={() => { setMsg(''); setSet({ member: String(cur.member_kobo / 100), leader: String(cur.leader_kobo / 100), start: String(cur.start_month).slice(0, 7) }); }}><IconGear /></button>} />
      <select aria-label="Month" value={month} onChange={(e) => setMonth(e.target.value)}>
        <option value="all">All time</option>
        {[...months].reverse().map((m) => <option key={m.month} value={m.month}>{monthLabel(m.month)}</option>)}
      </select>
      {msg && !set && <p className="msg" role="alert">{msg}</p>}
      <div className="stat-grid">
        <div className="stat"><p className="label">Received</p><strong>{naira(tot.got)}</strong><span className="hint">{pct}% of expected</span></div>
        <div className="stat"><p className="label">Expected</p><strong>{naira(tot.exp)}</strong></div>
        <div className="stat warn"><p className="label">Outstanding</p><strong>{naira(tot.exp - tot.got)}</strong></div>
        <div className="stat"><p className="label">People owing</p><strong>{peopleOwing}</strong>{cur && <span className="hint">{naira(cur.member_kobo)} member, {naira(cur.leader_kobo)} leader</span>}</div>
      </div>
      <div className="card stack">
        <p className="label">Received against expected</p>
        <DuesChart months={months} selected={month} onSelect={(m) => setMonth(month === m ? 'all' : m)} />
      </div>
      <div className="stack">
        <div className="section-title"><p className="label">Who is owing</p></div>
        <input type="search" placeholder="Search a name" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="group">
          {owing.map((r) => (
            <div key={r.profile_id} className="item pad">
              <span className="item-main"><strong>{r.full_name}</strong><span className="hint">{r.owing} month{r.owing > 1 ? 's' : ''}{r.last_paid ? ` · last paid ${mshort(r.last_paid)}` : ' · never paid'}</span></span>
              <strong>{naira(r.owing_kobo)}</strong>
            </div>
          ))}
          {!owing.length && <p className="hint pad">{rows.length ? 'Nobody is owing in this period.' : 'Nothing to show yet.'}</p>}
        </div>
      </div>
      <button className="link-btn" onClick={openEx}>Who is exempt</button>
      <Sheet open={!!ex} onClose={() => setEx(null)} title="Who is exempt">
        {ex && (
          <div className="stack">
            <p className="label">Does not pay dues</p>
            <div className="group">
              {ROLES.map(([k, label]) => (
                <button type="button" key={k} className="item pad sw-row" onClick={() => toggleRole(k)}>
                  <span className="item-main"><strong>{label}</strong></span>
                  <Switch on={ex.roles.includes(k)} label={label} />
                </button>
              ))}
            </div>
            <p className="label">Spare one person</p>
            <form className="stack" onSubmit={spare}>
              <select value={ex.pick} onChange={(e) => setEx({ ...ex, pick: e.target.value })} required aria-label="Person"><option value="">Choose a person...</option>{ex.people.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select>
              <label>Month (leave empty to spare them from all dues)<input type="month" value={ex.month} onChange={(e) => setEx({ ...ex, month: e.target.value })} /></label>
              <input value={ex.reason} maxLength={200} onChange={(e) => setEx({ ...ex, reason: e.target.value })} placeholder="Reason (optional)" aria-label="Reason" />
              <button className="btn sm" disabled={!ex.pick}>Spare</button>
            </form>
            {ex.waivers.length > 0 && (
              <div className="group">
                {ex.waivers.map((w) => (
                  <div className="item static pad wrapact" key={w.id}>
                    <span className="item-main"><strong>{w.profile?.full_name}</strong><span className="hint">{w.month ? monthLabel(w.month) : 'All dues'}{w.reason ? ` · ${w.reason}` : ''}</span></span>
                    <span className="item-actions"><button className="link-btn" onClick={() => unspare(w.id)}>Remove</button></span>
                  </div>
                ))}
              </div>
            )}
            {msg && <p className="msg" role="alert">{msg}</p>}
          </div>
        )}
      </Sheet>
      <Sheet open={!!set} onClose={() => setSet(null)} title="Dues rates" footer={<button className="btn" form="dues-form" disabled={busy}>{busy ? 'Saving...' : 'Save'}</button>}>
        {set && (
          <form id="dues-form" className="stack" onSubmit={save}>
            <label>Member rate a month (naira)<input inputMode="numeric" value={set.member} onChange={(e) => setSet({ ...set, member: e.target.value.replace(/\D/g, '') })} /></label>
            <label>Leader rate a month (naira)<input inputMode="numeric" value={set.leader} onChange={(e) => setSet({ ...set, leader: e.target.value.replace(/\D/g, '') })} /></label>
            <p className="hint">Leader rate applies to team leads, the HOD and the assistant HOD.</p>
            <label>Dues start from<input type="month" value={set.start} onChange={(e) => setSet({ ...set, start: e.target.value })} /></label>
            {msg && <p className="msg" role="alert">{msg}</p>}
          </form>
        )}
      </Sheet>
    </section>
  );
}

export default function Dues() {
  const { isAdmin, profile } = useAuth();
  const [tre, setTre] = useState(null);
  useEffect(() => { supabase.from('wallet_treasurers').select('profile_id').eq('profile_id', profile.id).then(({ data }) => setTre(!!data?.length)); }, [profile.id]);
  const { ready, enabled } = useDuesEnabled();
  if (!ready) return <div className="stack" aria-busy="true"><div className="skeleton" style={{ height: 120 }} /><div className="skeleton" style={{ height: 80 }} /></div>;
  if (!enabled) return <DuesSoon />;
  if (!isAdmin && tre === null) return null;
  return isAdmin || tre ? <DuesTracker /> : <Navigate to="/wallet" replace />;
}
