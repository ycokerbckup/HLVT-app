import Switch from '../components/Switch.jsx';
import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useAuth, ROLE_LABEL } from '../auth';
import { supabase } from '../supabase';
import { friendly } from '../errors';
import { saveTextFile } from '../platform/saveFile';
import PageHead from '../components/PageHead';
import Sheet from '../components/Sheet';
import { lockSupported, lockEnabled, enableLock, disableLock } from '../lock';
import { pushState, enablePush, disablePush, isIosBrowser } from '../push';
import { IconChevron, IconNews, IconCheck, IconWallet, IconGear2, IconTeams, IconManage, IconTicket, IconDownload } from '../components/icons';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const HEAD = ['Name', 'Email', 'Phone', 'Role', 'Status', 'Team', 'Join date', 'Birthday month', 'Birthday day', 'Dues status'];

// Quote every cell; neutralise anything a spreadsheet could read as a formula.
function cell(v, phone) {
  let t = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(t) && !(phone && /^[+\d\s()-]+$/.test(t))) t = `'${t}`;
  return `"${t.replace(/"/g, '""')}"`;
}
function toCsv(rows) {
  const lines = rows.map((r) => [r.full_name, r.email, r.phone, ROLE_LABEL[r.role] || r.role, r.status === 'active' ? 'Active' : 'Suspended', r.teams, r.joined || '', r.birth_month ? MONTHS[r.birth_month - 1] : '', r.birth_day || '', r.dues_status]
    .map((v, i) => cell(v, i === 2)).join(','));
  return '\uFEFF' + [HEAD.map((h) => cell(h)).join(','), ...lines].join('\r\n');
}

export default function More() {
  const { isAdmin, profile } = useAuth();
  const [lockOk, setLockOk] = useState(false);
  const [lockOn, setLockOn] = useState(false);
  useEffect(() => { lockSupported().then(setLockOk); if (profile?.id) setLockOn(lockEnabled(profile.id)); }, [profile?.id]);
  async function toggleLock() {
    setPmsg('');
    if (lockOn) { disableLock(profile.id); return setLockOn(false); }
    try { await enableLock(profile.id, profile.full_name); setLockOn(true); } catch (e) { setPmsg(e?.name === 'NotAllowedError' ? 'Face ID setup was cancelled.' : 'This device could not turn on Face ID lock.'); }
  }
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [pst, setPst] = useState('unsupported');
  const [pmsg, setPmsg] = useState('');
  useEffect(() => { pushState().then(setPst).catch(() => {}); }, []);
  async function togglePush() {
    setPmsg('');
    try { setPst(pst === 'on' ? await disablePush() : await enablePush()); } catch (e) { setPmsg(e.message || 'Could not change notifications.'); }
  }
  const [del, setDel] = useState(false);
  const [word, setWord] = useState('');
  const [delMsg, setDelMsg] = useState('');
  const Row = ({ to, icon, title, hint }) => (
    <Link className="item pad" to={to}>
      <span className="initials" aria-hidden="true">{icon}</span>
      <span className="item-main"><strong>{title}</strong><span className="hint">{hint}</span></span>
      <IconChevron />
    </Link>
  );

  async function exportMembers() {
    setBusy(true); setMsg('');
    const { data, error } = await supabase.rpc('export_members');
    setBusy(false);
    if (error) return setMsg(friendly(error));
    const name = `hlvt-members-${new Date().toISOString().slice(0, 10)}.csv`;
    try { await saveTextFile(name, toCsv(data || []), 'text/csv', 'HLVT members'); } catch (e) { setMsg('Could not save the file. Please try again.'); }
  }

  async function deleteAccount() {
    setBusy(true); setDelMsg('');
    const { error } = await supabase.rpc('delete_my_account');
    if (error) { setBusy(false); return setDelMsg(error.message?.startsWith('Hand over') || error.message?.startsWith('Cancel') || error.message?.startsWith('Return') ? error.message : friendly(error)); }
    await supabase.auth.signOut();
  }

  return (
    <section className="stack-lg">
      <PageHead title="More" />
      <div className="stack">
        <div className="section-title"><p className="label">Tools</p></div>
        <div className="group">
          <Row to="/wallet" icon={<IconWallet />} title="Wallet" hint="Give, and see the department balance" />
          <Row to="/learn" icon={<IconNews />} title="Learn" hint="Videos, links and notes shared by the team" />
          <Row to="/onboarding" icon={<IconCheck />} title="Onboarding" hint="Your getting-started checklist" />
          <Row to="/inventory" icon={<IconGear2 />} title="Gear" hint="Equipment list, check out and return" />
          <Row to="/tickets" icon={<IconTicket />} title="Tickets" hint="Report a problem or ask for a change" />
          <Row to="/feedback" icon={<IconNews />} title="Feedback" hint="Tell the HOD what is working and what is not" />
        </div>
      </div>
      {isAdmin && (
        <div className="stack">
          <div className="section-title"><p className="label">Manage</p></div>
          <div className="group">
            <Row to="/dues" icon={<IconWallet />} title="Dues" hint="Who owes, how much, and the monthly rates" />
            <Row to="/skills" icon={<IconCheck />} title="Skills" hint="Questions on the sign-up form and in profiles" />
            <Row to="/teams" icon={<IconTeams />} title="Teams" hint="Create teams, set leads, add members" />
            <Row to="/approvals" icon={<IconManage />} title="People" hint="Approve sign-ups, promote, change roles" />
            <button className="item pad" onClick={exportMembers} disabled={busy}>
              <span className="initials" aria-hidden="true"><IconDownload /></span>
              <span className="item-main"><strong>{busy ? 'Preparing...' : 'Export members'}</strong><span className="hint">CSV with name, contact, role, team, birthday and dues</span></span>
            </button>
          </div>
          {msg && <p className="msg" role="alert">{msg}</p>}
        </div>
      )}
      <div className="stack">
        <div className="section-title"><p className="label">Account</p></div>
        <div className="group">
          {lockOk && (
            <button className="item pad sw-row" onClick={toggleLock}>
              <span className="item-main"><strong>Lock with Face ID or passcode</strong>
                <span className="hint">{lockOn ? 'On. HLVT asks for Face ID or your passcode when you come back to it. Tap to turn off.' : 'Off. Tap to require Face ID or your passcode to open HLVT on this phone.'}</span></span>
              <Switch on={lockOn} label="Face ID or passcode lock" />
            </button>
          )}
          {(pst !== 'unsupported' || isIosBrowser()) && (
            <button className="item pad sw-row" onClick={togglePush} disabled={pst === 'blocked' || pst === 'unsupported'}>
              <span className="item-main"><strong>Notifications on this device</strong>
                <span className="hint">{pst === 'on' ? 'On. Tap to turn off.' : pst === 'blocked' ? 'Blocked in your browser settings.' : pst === 'unsupported' ? 'Add HLVT to your Home Screen first, then turn this on.' : 'Off. Tap to get alerts for messages and updates.'}</span></span>
              <Switch on={pst === 'on'} label="Notifications on this device" />
            </button>
          )}
          <a className="item pad" href="/privacy"><span className="item-main"><strong>Privacy policy</strong></span><IconChevron /></a>
          <a className="item pad" href="/terms"><span className="item-main"><strong>Terms of use</strong></span><IconChevron /></a>
          <button className="item pad" onClick={() => { setWord(''); setDelMsg(''); setDel(true); }}>
            <span className="item-main"><strong style={{ color: 'var(--err)' }}>Delete my account</strong><span className="hint">Erases your details and signs you out for good</span></span>
          </button>
        </div>
        {pmsg && <p className="msg" role="alert">{pmsg}</p>}
      </div>
      <Sheet open={del} onClose={() => setDel(false)} title="Delete your account?"
        footer={<button className="btn danger block" disabled={busy || word.trim().toUpperCase() !== 'DELETE'} onClick={deleteAccount}>{busy ? 'Deleting...' : 'Delete my account'}</button>}>
        <div className="stack">
          <p>Your name, contact details, picture and team memberships are erased and you cannot sign in again. Payments you made stay in the department's records without your name. This cannot be undone.</p>
          <label>Type DELETE to confirm<input value={word} onChange={(e) => setWord(e.target.value)} autoCapitalize="characters" autoComplete="off" /></label>
          {delMsg && <p className="msg" role="alert">{delMsg}</p>}
        </div>
      </Sheet>
    </section>
  );
}
