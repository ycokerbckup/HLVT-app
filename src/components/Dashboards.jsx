import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../supabase';
import { friendly } from '../errors';
import { IconChevron } from './icons';
import DuesChart from './DuesChart';
import { useDuesEnabled } from '../lib/features';

const naira = (k) => new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 }).format((k || 0) / 100);
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const when = (iso) => { const now = new Date(); if (iso === ymd(now)) return 'Today'; const t = new Date(now); t.setDate(t.getDate() + 1); if (iso === ymd(t)) return 'Tomorrow'; return new Date(iso + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }); };
const day = (iso) => new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

function Stat({ label, value, hint, warn, to }) {
  const inner = <><p className="label">{label}</p><strong>{value}</strong>{hint && <span className="hint">{hint}</span>}</>;
  return to ? <Link to={to} className={warn ? 'stat warn' : 'stat'}>{inner}</Link> : <div className={warn ? 'stat warn' : 'stat'}>{inner}</div>;
}
function Meter({ a = 0, b = 0, c = 0, label }) {
  return <div className="meter" role="img" aria-label={label}><i className="a" style={{ flex: a }} /><i className="b" style={{ flex: b }} /><i className="c" style={{ flex: c }} /></div>;
}

export function AdminDashboard() {
  const { enabled: duesOn } = useDuesEnabled();
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [party, setParty] = useState([]);
  useEffect(() => {
    supabase.rpc('admin_dashboard').then(({ data, error }) => (error ? setErr(friendly(error)) : setD(data)));
    supabase.rpc('upcoming_celebrations').then(({ data }) => setParty(data || []));
  }, []);
  if (err) return <p className="msg" role="alert">{err}</p>;
  if (!d) return <div className="skeleton" style={{ height: 220 }} />;
  const { people, dues, wallet, items, attendance: a } = d;
  const todo = [
    [items.pending_people, 'sign-up', 'waiting for approval', '/approvals'],
    [wallet.awaiting_approval, 'withdrawal', 'awaiting HOD approval', '/wallet'],
    [wallet.awaiting_cash, 'withdrawal', 'approved, cash not yet withdrawn', '/wallet'],
    [items.open_covers, 'cover request', 'still open', '/calendar'],
    [items.unrostered, 'upcoming event', 'with nobody rostered', '/calendar'],
    [items.gear_overdue, 'gear item', 'overdue for return', '/inventory'],
    [items.gear_repair, 'gear item', 'in for repair', '/inventory'],
    [items.open_tickets, 'open ticket', 'waiting for a reply', '/tickets'],
  ].filter(([n]) => n > 0);
  const att = a.on_time + a.late + a.absent;
  return (
    <div className="stack">
      <div className="section-title"><p className="label">Department at a glance</p></div>
      <div className="stat-grid">
        <Stat label="Active members" value={people.active} hint={`${people.assimilation} in assimilation`} to="/approvals" />
        {duesOn ? (
          <Stat label="Owing dues" value={dues.all_owing.people} hint={`${naira(dues.all_owing.kobo)} in total`} warn={dues.all_owing.people > 0} to="/dues" />
        ) : <Stat label="Dues" value="Soon" hint="Opens after Paystack set-up" to="/dues" />}
        <Stat label="Balance" value={naira(wallet.balance_kobo)} hint={`${naira(wallet.in_month_kobo)} in this month`} to="/wallet" />
        <Stat label="Unavailable" value={people.unavailable} hint={`${people.suspended} suspended`} />
      </div>

      {duesOn ? (
      <div className="card stack">
        <div className="between"><p className="label">Dues, last 6 months</p><Link className="link-btn" to="/dues">Open tracker</Link></div>
        <DuesChart months={dues.months || []} hint={false} />
        <p className="hint">{naira(dues.month_collected)} collected this month · {dues.month_paid} paid · {dues.month_owing} still owing</p>
        {dues.top_owing?.length > 0 && (
          <div className="group">
            {dues.top_owing.map((p) => <div key={p.id} className="item pad"><span className="item-main"><strong>{p.name}</strong><span className="hint">{p.months} month{p.months > 1 ? 's' : ''}</span></span><strong>{naira(p.kobo)}</strong></div>)}
          </div>
        )}
        <p className="hint">Reminders go to members who owe on the 15th and the 25th of each month.</p>
      </div>
      ) : (
        <Link to="/dues" className="card item pad"><span className="item-main"><strong>Dues are coming soon</strong><span className="hint">Payments open once our Paystack set-up is cleared.</span></span><IconChevron /></Link>
      )}

      <div className="card stack">
        <p className="label">Needs attention</p>
        {todo.length ? (
          <div className="group todo">
            {todo.map(([n, noun, rest, to]) => <Link key={rest} to={to} className="item pad"><span className="item-main"><strong>{n} {noun}{n > 1 ? 's' : ''}</strong><span className="hint">{rest}</span></span><IconChevron /></Link>)}
          </div>
        ) : <p className="hint">Nothing needs attention right now.</p>}
      </div>

      <div className="card stack">
        <p className="label">Celebrating in the next 7 days</p>
        {party.length ? (
          <div className="group">
            {party.map((c) => (
              <Link key={`${c.on_date}-${c.profile_id}-${c.kind}`} to={`/chat/dm/${c.profile_id}`} className="item pad">
                <span className="item-main"><strong>{c.full_name}</strong><span className="hint">{c.label}</span></span>
                <span className="chip">{when(c.on_date)}</span>
              </Link>
            ))}
          </div>
        ) : <p className="hint">No birthdays or milestones this week.</p>}
      </div>

      <div className="card stack">
        <p className="label">Attendance, last 30 days</p>
        <Meter a={a.on_time} b={a.late} c={a.absent} label="On time, late and absent" />
        <p className="hint">{att ? `${Math.round((a.on_time / att) * 100)}% on time` : 'No check-ins yet'} · {a.on_time} on time · {a.late} late · {a.absent} absent · {a.excused} excused</p>
      </div>

      {d.events?.length > 0 && (
        <div className="stack">
          <div className="section-title"><p className="label">Coming up</p></div>
          <div className="group">
            {d.events.map((e) => <Link key={e.id} to="/calendar" className="item pad"><span className="item-main"><strong>{e.title}</strong><span className="hint">{day(e.starts_at)} · {e.rostered} rostered</span></span><IconChevron /></Link>)}
          </div>
        </div>
      )}
    </div>
  );
}

export function LeadDashboard() {
  const { enabled: duesOn } = useDuesEnabled();
  const [d, setD] = useState(null);
  useEffect(() => { supabase.rpc('lead_dashboard').then(({ data }) => setD(Array.isArray(data) ? data : [])); }, []);
  if (!d || !d.length) return null;
  return (
    <div className="stack">
      <div className="section-title"><p className="label">Your {d.length > 1 ? 'teams' : 'team'}</p></div>
      {d.map((t) => {
        const att = t.on_time + t.late + t.absent;
        return (
          <div key={t.id} className="card stack">
            <div className="between"><strong>{t.name}</strong><span className="hint">{t.members} members</span></div>
            <div className="stat-grid">
              <Stat label="Next 14 days" value={t.upcoming} hint="events" />
              <Stat label="Not rostered" value={t.unrostered} warn={t.unrostered > 0} />
              <Stat label="Open covers" value={t.open_covers} warn={t.open_covers > 0} />
              {duesOn ? <Stat label="Owing dues" value={t.dues_owing} hint={`${t.unavailable} unavailable`} warn={t.dues_owing > 0} /> : <Stat label="Dues" value="Soon" hint="Opens after Paystack set-up" />}
            </div>
            <Meter a={t.on_time} b={t.late} c={t.absent} label="Team attendance" />
            <p className="hint">{att ? `${Math.round((t.on_time / att) * 100)}% on time, last 30 days` : 'No check-ins in the last 30 days'}</p>
            {t.next && <p className="hint">Next: <strong>{t.next.title}</strong> · {day(t.next.starts_at)}</p>}
          </div>
        );
      })}
    </div>
  );
}
