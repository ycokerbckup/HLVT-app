import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth, ROLE_LABEL } from '../auth';
import { supabase } from '../supabase';
import { friendly } from '../errors';
import PageHead from '../components/PageHead';
import Sheet from '../components/Sheet';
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
  const { isAdmin } = useAuth();
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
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
    const file = new File([toCsv(data || [])], name, { type: 'text/csv' });
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent);
    if (ios && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title: 'HLVT members' }); return; } catch (e) { if (e?.name === 'AbortError') return; }
    }
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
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
        </div>
      </div>
      {isAdmin && (
        <div className="stack">
          <div className="section-title"><p className="label">Manage</p></div>
          <div className="group">
            <Row to="/dues" icon={<IconWallet />} title="Dues" hint="Who owes, how much, and the monthly rates" />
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
          <button className="item pad" onClick={() => { setWord(''); setDelMsg(''); setDel(true); }}>
            <span className="item-main"><strong style={{ color: 'var(--err)' }}>Delete my account</strong><span className="hint">Erases your details and signs you out for good</span></span>
          </button>
        </div>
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
