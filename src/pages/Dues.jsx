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
const RANGES = { '3': 'Last 3 months', '6': 'Last 6 months', '12': 'Last 12 months' };

export default function Dues() {
  const { profile } = useAuth();
  const isHod = profile.role === 'hod';
  const [range, setRange] = useState('6');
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
    const from = iso(new Date(Date.UTC(now.getFullYear(), now.getMonth() - (Number(range) - 1), 1)));
    const [r, m, s] = await Promise.all([
      supabase.rpc('dues_report', { p_from: from, p_to: to }),
      supabase.rpc('dues_by_month', { p_from: from, p_to: to }),
      supabase.from('dues_settings').select('member_kobo,leader_kobo,start_month').single(),
    ]);
    const err = r.error || m.error || s.error;
    if (err) return setMsg(friendly(err));
    setMsg(''); setRows(r.data || []); setMonths(m.data || []); setCur(s.data);
  }, [range]);
  useEffect(() => { load(); }, [load]);

  const tot = useMemo(() => rows.reduce((a, r) => ({ owing: a.owing + Number(r.owing_kobo), paid: a.paid + Number(r.paid_kobo), people: a.people + (r.owing > 0 ? 1 : 0) }), { owing: 0, paid: 0, people: 0 }), [rows]);
  const owing = rows.filter((r) => r.owing > 0 && r.full_name.toLowerCase().includes(q.toLowerCase())).sort((a, b) => Number(b.owing_kobo) - Number(a.owing_kobo));
  const maxM = Math.max(1, ...months.map((m) => m.paid + m.owing));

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
      <PageHead eyebrow="Department" title="Dues" action={isHod && cur && <button className="icon-btn" aria-label="Dues rates" onClick={() => { setMsg(''); setSet({ member: String(cur.member_kobo / 100), leader: String(cur.leader_kobo / 100), start: String(cur.start_month).slice(0, 7) }); }}><IconGear /></button>} />
      <div className="seg" role="group" aria-label="Period">
        {Object.entries(RANGES).map(([k, v]) => <button key={k} type="button" aria-pressed={range === k} onClick={() => setRange(k)}>{k} mo</button>)}
      </div>
      {msg && !set && <p className="msg" role="alert">{msg}</p>}
      <div className="stat-grid">
        <div className="stat"><p className="label">Collected</p><strong>{naira(tot.paid)}</strong></div>
        <div className="stat"><p className="label">Owing</p><strong>{naira(tot.owing)}</strong></div>
        <div className="stat"><p className="label">People owing</p><strong>{tot.people}</strong></div>
        <div className="stat"><p className="label">Rates a month</p><strong>{cur ? `${naira(cur.member_kobo)} / ${naira(cur.leader_kobo)}` : '...'}</strong><span className="hint">member / leader</span></div>
      </div>
      <div className="card stack">
        <p className="label">Paid and owing by month</p>
        <div className="bars" role="img" aria-label="Paid versus owing members each month">
          {months.map((m) => (
            <div key={m.month} className="bar-col">
              <div className="bar-stack" style={{ height: `${((m.paid + m.owing) / maxM) * 100}%` }}>
                <i className="bar-owing" style={{ flex: m.owing }} />
                <i className="bar-paid" style={{ flex: m.paid }} />
              </div>
              <span className="hint">{mshort(m.month)}</span>
            </div>
          ))}
        </div>
        <p className="hint"><i className="dot paid" /> Paid <i className="dot owing" /> Owing</p>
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
