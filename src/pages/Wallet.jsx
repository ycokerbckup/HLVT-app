import { useDuesEnabled } from '../lib/features';
import { useEffect, useState, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth';
import { supabase } from '../supabase';
import { friendly } from '../errors';
import PageHead from '../components/PageHead';
import Sheet from '../components/Sheet';
import { confirmMoney } from '../components/MoneyGate';
import { Link } from 'react-router-dom';
import { IconHeart, IconArrowUp, IconChart, IconPlus, IconGear, IconRefresh, IconWallet, IconEye, IconEyeOff } from '../components/icons';

const naira = (k) => new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', minimumFractionDigits: k % 100 ? 2 : 0, maximumFractionDigits: 2 }).format(k / 100);
const when = (iso) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
const LABELS = { dues: 'Dues', equipment: 'Equipment fund', event: 'Event or outreach', other: 'Other' };
const PURPOSES = { equipment: 'Equipment fund', event: 'Event or outreach', other: 'Other' };
const mlabel = (m) => new Date(m + 'T12:00:00').toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
const KIND = { contribution: 'Contribution', fee: 'Paystack fee', withdrawal: 'Withdrawal' };
const STATUS = { requested: 'Awaiting HOD', approved: 'Approved', rejected: 'Declined', disbursed: 'Withdrawn', cancelled: 'Cancelled' };
const QUICK = [1000, 2000, 5000, 10000];

export default function Wallet() {
  const { profile, isAdmin } = useAuth();
  const isHod = profile.role === 'hod';
  const [sum, setSum] = useState(null);
  const [treasurers, setTreasurers] = useState([]);
  const [mine, setMine] = useState([]);
  const [ledger, setLedger] = useState([]);
  const [wds, setWds] = useState([]);
  const [tab, setTab] = useState('you');
  const [msg, setMsg] = useState('');
  const [banner, setBanner] = useState('');
  const [busy, setBusy] = useState(false);
  const [hide, setHide] = useState(() => { try { return localStorage.getItem('hlvt.hideBalance') === '1'; } catch { return false; } });
  const toggleHide = () => setHide((h) => { try { localStorage.setItem('hlvt.hideBalance', h ? '0' : '1'); } catch { /* private mode */ } return !h; });
  const [give, setGive] = useState(null);
  const [dues, setDues] = useState(null);
  const { enabled: duesOn } = useDuesEnabled();
  const [due, setDue] = useState(null);
  const [req, setReq] = useState(null);
  const [decline, setDecline] = useState(null);
  const [setup, setSetup] = useState(null);
  const [params, setParams] = useSearchParams();
  const isTreasurer = treasurers.some((t) => t.profile_id === profile.id);
  const staff = isAdmin || isTreasurer;
  const held = profile.status === 'suspended';

  const load = useCallback(async () => {
    const [s, t, p, l, w, d] = await Promise.all([
      supabase.rpc('wallet_summary'),
      supabase.from('wallet_treasurers').select('profile_id,p:profile_id(full_name)'),
      supabase.from('wallet_payments').select('id,amount_kobo,purpose,status,created_at,reference').eq('profile_id', profile.id).order('created_at', { ascending: false }).limit(30),
      supabase.from('wallet_ledger').select('id,kind,direction,amount_kobo,memo,created_at,who:profile_id(full_name)').order('created_at', { ascending: false }).limit(100),
      supabase.from('wallet_withdrawals').select('id,amount_kobo,reason,status,created_at,decision_note,requested_by,by:requested_by(full_name)').order('created_at', { ascending: false }).limit(50),
      supabase.rpc('my_dues'),
    ]);
    const err = s.error || t.error || p.error || l.error || w.error;
    if (err) return setMsg(friendly(err));
    setMsg('');
    setSum((s.data && s.data[0]) || { balance_kobo: 0, committed_kobo: 0 });
    setTreasurers(t.data || []); setMine(p.data || []); setLedger(l.data || []); setWds(w.data || []); setDues(d.data || null);
  }, [profile.id]);
  useEffect(() => { load(); }, [load]);

  // coming back from Paystack: confirm the payment straight away
  const ref = params.get('reference') || params.get('trxref');
  useEffect(() => {
    if (!ref) return;
    setBanner('Confirming your payment...');
    supabase.functions.invoke('wallet-pay', { body: { action: 'verify', reference: ref } }).then(({ data }) => {
      setBanner(data?.status === 'success' ? 'Payment received. Thank you.' : data?.status === 'failed' ? 'That payment did not go through.' : 'Your payment is still being confirmed. It will show here shortly.');
      setParams({}, { replace: true }); load();
    }).catch(() => { setBanner('We could not confirm the payment yet. Check again in a moment.'); setParams({}, { replace: true }); });
  }, [ref]); // eslint-disable-line react-hooks/exhaustive-deps

  async function startGive(e) {
    e.preventDefault();
    if (!(await confirmMoney(profile))) return setMsg('Confirmation cancelled. Nothing was sent.');
    setBusy(true); setMsg('');
    const { data, error } = await supabase.functions.invoke('wallet-pay', { body: { action: 'init', amount_naira: Number(give.amount), purpose: give.purpose, note: give.note } });
    if (error || !data?.ok) { setBusy(false); return setMsg(friendly(new Error(data?.error || 'wallet_pay_failed'))); }
    window.location.href = data.url;
  }
  const owingMonths = (dues?.months || []).filter((m) => m.status === 'owing');
  const unpaid = (dues?.months || []).filter((m) => m.status === 'owing' || m.status === 'upcoming');
  const maxMonths = Math.min(unpaid.length, owingMonths.length + 12);
  async function startDues() {
    if (!(await confirmMoney(profile))) return setMsg('Confirmation cancelled. Nothing was sent.');
    setBusy(true); setMsg('');
    const { data, error } = await supabase.functions.invoke('wallet-pay', { body: { action: 'init', kind: 'dues', months: due.months } });
    if (error || !data?.ok) { setBusy(false); return setMsg(friendly(new Error(data?.error || 'wallet_pay_failed'))); }
    window.location.href = data.url;
  }
  async function recheck(r) {
    setBusy(true);
    const { data } = await supabase.functions.invoke('wallet-pay', { body: { action: 'verify', reference: r } });
    setBusy(false);
    setBanner(data?.status === 'success' ? 'Payment confirmed.' : 'Still waiting for confirmation from Paystack.');
    load();
  }
  const MONEY = ['request_withdrawal', 'confirm_disbursed', 'set_treasurer'];
  async function rpc(name, args, after) {
    if ((MONEY.includes(name) || (name === 'decide_withdrawal' && args.p_approve)) && !(await confirmMoney(profile))) return setMsg('Confirmation cancelled. Nothing was changed.');
    setBusy(true); setMsg('');
    const { error } = await supabase.rpc(name, args);
    setBusy(false);
    if (error) return setMsg(friendly(error));
    after?.(); load();
  }
  const reqOk = req && Number(req.amount) > 0 && req.reason.trim().length >= 3;
  const available = sum ? sum.balance_kobo - sum.committed_kobo : 0;
  const tabs = [['you', 'You'], ...(staff ? [['ledger', 'Ledger'], ['wd', 'Requests']] : [])];

  return (
    <section className="stack-lg">
      <PageHead title="Wallet" action={isHod && <button className="icon-btn" aria-label="Choose the treasurer" onClick={() => { setMsg(''); setSetup({ pick: '', people: null }); supabase.from('profiles').select('id,full_name').eq('status', 'active').neq('role', 'hod').order('full_name').then(({ data }) => setSetup({ pick: '', people: data || [] })); }}><IconGear /></button>} />
      <div className="wcard">
        <div className="wcard-top">
          <span className="wchip" aria-hidden="true"><i /><i /><i /><i /></span>
          <button type="button" className="wtap-btn" onClick={toggleHide} aria-pressed={hide} aria-label={hide ? 'Show balance' : 'Hide balance'}>{hide ? <IconEyeOff /> : <IconEye />}</button>
        </div>
        <p className="wlabel">{held ? 'Dues you owe' : 'Department balance'}</p>
        <h2 className="wmoney">{hide ? '₦ ••••••' : held ? (dues ? naira(owingMonths.length * (dues.rate_kobo || 0)) : '...') : sum ? naira(sum.balance_kobo) : '...'}</h2>
        <div className="wcard-foot">
          <span>HLVT · Harvesters Lekki</span>
          {staff && sum?.committed_kobo > 0 && <span>{hide ? '••••' : naira(available)} available</span>}
        </div>
      </div>
      <div className="actions">
        {dues?.applies && duesOn && <button className="act" onClick={() => { setMsg(''); setDue({ months: Math.max(1, Math.min(owingMonths.length || 1, maxMonths)) }); }}><span><IconWallet /></span>Pay dues</button>}
        {!held && <button className={duesOn ? 'act' : 'act locked'} disabled={!duesOn} onClick={() => { setMsg(''); setGive({ amount: '', purpose: 'equipment', note: '' }); }}><span><IconHeart /></span>Give{!duesOn && <em className="soon-tag">Soon</em>}</button>}
        {isTreasurer && <button className={duesOn ? 'act' : 'act locked'} disabled={!duesOn} onClick={() => { setMsg(''); setReq({ amount: '', reason: '' }); }}><span><IconArrowUp /></span>Withdraw{!duesOn && <em className="soon-tag">Soon</em>}</button>}
        {(isAdmin || (dues?.applies && !duesOn)) && <Link className="act" to="/dues"><span><IconChart /></span>Dues</Link>}
      </div>
      {dues?.applies && duesOn && <p className="hint center-text">{owingMonths.length ? `You owe ${owingMonths.length} month${owingMonths.length > 1 ? 's' : ''}, ${naira(owingMonths.length * dues.rate_kobo)}.` : 'Your dues are up to date.'}</p>}
      {banner && <p className="msg ok" role="status">{banner}</p>}
      {msg && !give && !due && !req && !decline && !setup && <p className="msg" role="alert">{msg}</p>}
      {tabs.length > 1 && (
        <div className="tabs" role="tablist">{tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'tab on' : 'tab'} onClick={() => setTab(k)}>{l}</button>)}</div>
      )}

      {tab === 'you' && (
        <div className="stack">
          <div className="section-title"><p className="label">Your giving</p></div>
          {mine.length === 0 ? <p className="empty">You have not given yet.</p> : (
            <div className="group">
              {mine.map((p) => (
                <div className="item pad" key={p.id}>
                  <span className="item-main"><strong>{naira(p.amount_kobo)}</strong><span className="hint">{LABELS[p.purpose]} · {when(p.created_at)}</span></span>
                  {p.status === 'success' && <span className="badge soft">Received</span>}
                  {p.status === 'failed' && <span className="badge warn">Failed</span>}
                  {p.status === 'pending' && <button className="link-btn" disabled={busy} onClick={() => recheck(p.reference)}><IconRefresh />Check</button>}
                </div>
              ))}
            </div>
          )}
          {isTreasurer ? <p className="hint">You are the treasurer. Use Withdraw on the card to request money.</p> : treasurers.length > 0 && <p className="hint">Treasurer: {treasurers.map((t) => t.p?.full_name).filter(Boolean).join(', ')}</p>}
        </div>
      )}

      {tab === 'ledger' && (
        <div className="stack">
          {ledger.length === 0 ? <p className="empty">No transactions yet.</p> : (
            <div className="group">
              {ledger.map((e) => (
                <div className="item pad" key={e.id}>
                  <span className="item-main"><strong>{KIND[e.kind]}{e.who?.full_name ? ` · ${e.who.full_name}` : ''}</strong><span className="hint">{[e.memo, when(e.created_at)].filter(Boolean).join(' · ')}</span></span>
                  <strong className={e.direction === 'in' ? 'amt in' : 'amt out'}>{e.direction === 'in' ? '+' : '-'}{naira(e.amount_kobo)}</strong>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'wd' && (
        <div className="stack">
          {treasurers.length === 0 && <p className="hint">{isHod ? 'Choose a treasurer with the gear icon above to start requesting withdrawals.' : 'No treasurer has been chosen yet.'}</p>}
          {wds.length === 0 ? <p className="empty">No withdrawal requests yet.</p> : (
            <div className="group">
              {wds.map((w) => (
                <div className="item pad wd" key={w.id}>
                  <span className="item-main">
                    <span className="wd-top"><strong>{naira(w.amount_kobo)}</strong><span className={w.status === 'rejected' ? 'badge warn' : 'badge soft'}>{STATUS[w.status]}</span></span>
                    <span className="hint">{w.reason}</span>
                    <span className="hint">{w.by?.full_name} · {when(w.created_at)}</span>
                    {w.decision_note && <span className="hint">HOD: {w.decision_note}</span>}
                    {w.status === 'requested' && isHod && w.requested_by !== profile.id && (
                      <span className="row-actions">
                        <button className="btn sm" disabled={busy} onClick={() => window.confirm(`Approve ${naira(w.amount_kobo)} for "${w.reason}"?`) && rpc('decide_withdrawal', { p_id: w.id, p_approve: true, p_note: null })}>Approve</button>
                        <button className="btn sm ghost" disabled={busy} onClick={() => { setMsg(''); setDecline({ id: w.id, note: '' }); }}>Decline</button>
                      </span>
                    )}
                    {w.status === 'approved' && w.requested_by === profile.id && (
                      <span className="stack" style={{ gap: 8 }}>
                        <span className="hint">Withdraw the money from the bank app yourself, then confirm here.</span>
                        <span className="row-actions">
                          <button className="btn sm" disabled={busy} onClick={() => window.confirm(`Confirm you have withdrawn ${naira(w.amount_kobo)}? This deducts it from the wallet and tells the HOD and assistant HOD.`) && rpc('confirm_disbursed', { p_id: w.id })}>I have withdrawn it</button>
                          <button className="btn sm ghost" disabled={busy} onClick={() => rpc('cancel_withdrawal', { p_id: w.id })}>Cancel</button>
                        </span>
                      </span>
                    )}
                    {w.status === 'requested' && w.requested_by === profile.id && <span className="row-actions"><button className="btn sm ghost" disabled={busy} onClick={() => rpc('cancel_withdrawal', { p_id: w.id })}>Cancel request</button></span>}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <Sheet open={!!due} onClose={() => setDue(null)} title="Pay dues"
        footer={<button className="btn" disabled={busy || !due || maxMonths < 1} onClick={startDues}>{busy ? 'Opening Paystack...' : `Pay ${due ? naira(due.months * (dues?.rate_kobo || 0)) : ''}`}</button>}>
        {due && dues && (
          <div className="stack">
            <p className="hint">{naira(dues.rate_kobo)} a month. Owed months are paid first, then months ahead (up to 12 ahead).</p>
            <div className="between">
              <button type="button" className="step-btn" aria-label="Fewer months" disabled={due.months <= 1} onClick={() => setDue({ months: due.months - 1 })}>−</button>
              <strong>{due.months} month{due.months > 1 ? 's' : ''}</strong>
              <button type="button" className="step-btn" aria-label="More months" disabled={due.months >= maxMonths} onClick={() => setDue({ months: due.months + 1 })}>+</button>
            </div>
            <div className="pill-row">{unpaid.slice(0, due.months).map((m) => <span key={m.month} className={m.status === 'owing' ? 'pill on' : 'pill'}>{mlabel(m.month)}</span>)}</div>
            {msg && <p className="msg" role="alert">{msg}</p>}
          </div>
        )}
      </Sheet>

      <Sheet open={!!give} onClose={() => setGive(null)} title="Give"
        footer={<button className="btn" form="give-form" disabled={busy || !(Number(give?.amount) >= 100)}>{busy ? 'Opening Paystack...' : 'Continue to Paystack'}</button>}>
        {give && (
          <form id="give-form" className="stack" onSubmit={startGive}>
            <div className="pill-row" role="group" aria-label="Quick amounts">
              {QUICK.map((q) => <button type="button" key={q} className={Number(give.amount) === q ? 'pill on' : 'pill'} onClick={() => setGive({ ...give, amount: String(q) })}>{naira(q * 100)}</button>)}
            </div>
            <label>Amount in naira<input inputMode="numeric" pattern="[0-9]*" value={give.amount} onChange={(e) => setGive({ ...give, amount: e.target.value.replace(/\D/g, '').slice(0, 7) })} placeholder="5000" /></label>
            <label>What is it for
              <select value={give.purpose} onChange={(e) => setGive({ ...give, purpose: e.target.value })}>{Object.entries(PURPOSES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            </label>
            <label>Note (optional)<input value={give.note} maxLength={200} onChange={(e) => setGive({ ...give, note: e.target.value })} /></label>
            <p className="hint">You will pay on Paystack's secure page with a card, bank transfer or USSD, then come back here.</p>
            {msg && <p className="msg" role="alert">{msg}</p>}
          </form>
        )}
      </Sheet>

      <Sheet open={!!req} onClose={() => setReq(null)} title="Withdraw"
        footer={<button className="btn" form="req-form" disabled={busy || !reqOk}>{busy ? 'Sending...' : 'Request withdrawal'}</button>}>
        {req && (
          <form id="req-form" className="stack" onSubmit={(e) => { e.preventDefault(); rpc('request_withdrawal', { p_amount_kobo: Math.round(Number(req.amount) * 100), p_reason: req.reason }, () => setReq(null)); }}>
            <p className="hint">Available to request: {naira(Math.max(available, 0))}</p>
            <label>Amount in naira<input inputMode="decimal" value={req.amount} onChange={(e) => setReq({ ...req, amount: e.target.value.replace(/[^\d.]/g, '').slice(0, 10) })} placeholder="50000" /></label>
            <label>What is it for?<input maxLength={300} value={req.reason} onChange={(e) => setReq({ ...req, reason: e.target.value })} placeholder="Camera battery" /></label>
            <p className="hint">The HOD approves it, then you withdraw the cash from the bank app and confirm here.</p>
            {msg && <p className="msg" role="alert">{msg}</p>}
          </form>
        )}
      </Sheet>

      <Sheet open={!!decline} onClose={() => setDecline(null)} title="Decline request"
        footer={<button className="btn" form="dec-form" disabled={busy}>{busy ? 'Saving...' : 'Decline'}</button>}>
        {decline && (
          <form id="dec-form" className="stack" onSubmit={(e) => { e.preventDefault(); rpc('decide_withdrawal', { p_id: decline.id, p_approve: false, p_note: decline.note }, () => setDecline(null)); }}>
            <label>Reason (optional)<input value={decline.note} maxLength={300} onChange={(e) => setDecline({ ...decline, note: e.target.value })} placeholder="Tell the treasurer why" /></label>
            {msg && <p className="msg" role="alert">{msg}</p>}
          </form>
        )}
      </Sheet>

      <Sheet open={!!setup} onClose={() => setSetup(null)} title="Treasurer">
        {setup && (
          <div className="stack">
            <p className="hint">The treasurer requests withdrawals. You approve them. The HOD cannot be the treasurer.</p>
            {treasurers.length > 0 && (
              <div className="group plain">
                {treasurers.map((t) => (
                  <div className="item" key={t.profile_id}><span className="item-main"><strong>{t.p?.full_name}</strong><span className="hint">Treasurer</span></span>
                    <button className="btn sm ghost" disabled={busy} onClick={() => rpc('set_treasurer', { p_profile: t.profile_id, p_on: false })}>Remove</button></div>
                ))}
              </div>
            )}
            <label>Add a treasurer
              <select value={setup.pick} onChange={(e) => setSetup({ ...setup, pick: e.target.value })}>
                <option value="">Choose a member</option>
                {(setup.people || []).filter((p) => !treasurers.some((t) => t.profile_id === p.id)).map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
              </select>
            </label>
            {msg && <p className="msg" role="alert">{msg}</p>}
            <button className="btn" disabled={busy || !setup.pick} onClick={() => rpc('set_treasurer', { p_profile: setup.pick, p_on: true }, () => setSetup({ ...setup, pick: '' }))}>Make treasurer</button>
          </div>
        )}
      </Sheet>
    </section>
  );
}
