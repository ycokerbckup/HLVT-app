import { useEffect, useState, useCallback, useMemo } from 'react';
import { useAuth } from '../auth';
import { supabase } from '../supabase';
import { friendly } from '../errors';
import PageHead from '../components/PageHead';
import Sheet from '../components/Sheet';
import { IconGear } from '../components/icons';

const naira = (k) => new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 }).format((k || 0) / 100);
const iso = (d) => d.toISOString().slice(0, 10);
const mshort = (m) => new Date(m + 'T12:00:00').toLocaleDateString('en-GB', { month: 'short' });
const monthStart = (d) => new Date(Date.UTC(d.getFullYear(), d.getMonth(), 1));
const short = (k) => { const n = (k || 0) / 100; return n >= 1e6 ? `₦${+(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `₦${+(n / 1e3).toFixed(0)}k` : `₦${n}`; };
const monthLabel = (m) => new Date(m + 'T12:00:00').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
const endOf = (m) => { const d = new Date(m + 'T12:00:00'); return iso(new Date(Date.UTC(d.getFullYear(), d.getMonth() + 1, 0))); };

export default function Dues() {
  const { profile } = useAuth();
  const isHod = profile.role === 'hod';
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
    const st = await supabase.from('dues_settings').select('member_kobo,leader_kobo,start_month').single();
    if (st.error) return setMsg(friendly(st.error));
    const start = String(st.data.start_month);
    const from = start > floor ? start : floor; // all time, up to 36 months back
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
  const top = Math.max(1, ...months.map((m) => Number(m.paid_kobo) + Number(m.owing_kobo)));
  const pct = tot.exp ? Math.round((tot.got / tot.exp) * 100) : 0;

  async function save(e) {
    e.preventDefault();
    setBusy(true); setMsg('');
    const { error } = await supabase.rpc('set_dues', { p_member: Math.round(Number(set.member) * 100), p_leader: Math.round(Number(set.leader) * 100), p_start: set.start + '-01' });
    setBusy(false);
    if (error) return setMsg(friendly(error));
    setSet(null); load();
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
        <div className="gchart" role="img" aria-label="Dues received against expected for each month">
          <div className="gy"><span>{short(top)}</span><span>{short(top / 2)}</span><span>0</span></div>
          <div className="gplot">
            {months.map((m) => {
              const exp = Number(m.paid_kobo) + Number(m.owing_kobo);
              return (
                <button type="button" key={m.month} className={month === m.month ? 'gcol on' : 'gcol'} aria-label={`${monthLabel(m.month)}: received ${naira(m.paid_kobo)} of ${naira(exp)}`} onClick={() => setMonth(month === m.month ? 'all' : m.month)}>
                  <span className="gbars"><i className="gb exp" style={{ height: `${(exp / top) * 100}%` }} /><i className="gb got" style={{ height: `${(Number(m.paid_kobo) / top) * 100}%` }} /></span>
                  <span className="hint">{mshort(m.month)}</span>
                </button>
              );
            })}
          </div>
        </div>
        <p className="hint"><i className="dot paid" /> Received <i className="dot exp" /> Expected. Tap a month to focus on it.</p>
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
