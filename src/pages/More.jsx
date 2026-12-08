import { Link } from 'react-router-dom';
import { useAuth } from '../auth';
import PageHead from '../components/PageHead';
import { IconChevron, IconNews, IconCheck, IconWallet, IconGear2, IconTeams, IconManage } from '../components/icons';

export default function More() {
  const { isAdmin } = useAuth();
  const Row = ({ to, icon, title, hint }) => (
    <Link className="item pad" to={to}>
      <span className="initials" aria-hidden="true">{icon}</span>
      <span className="item-main"><strong>{title}</strong><span className="hint">{hint}</span></span>
      <IconChevron />
    </Link>
  );
  return (
    <section className="stack-lg">
      <PageHead eyebrow="Department" title="More" />
      <div className="stack">
        <div className="section-title"><p className="label">Tools</p></div>
        <div className="group">
          <Row to="/wallet" icon={<IconWallet />} title="Wallet" hint="Give, and see the department balance" />
          <Row to="/learn" icon={<IconNews />} title="Learn" hint="Videos, links and notes shared by the team" />
          <Row to="/onboarding" icon={<IconCheck />} title="Onboarding" hint="Your getting-started checklist" />
          <Row to="/inventory" icon={<IconGear2 />} title="Gear" hint="Equipment list, check out and return" />
        </div>
      </div>
      {isAdmin && (
        <div className="stack">
          <div className="section-title"><p className="label">Manage</p></div>
          <div className="group">
            <Row to="/dues" icon={<IconWallet />} title="Dues" hint="Who owes, how much, and the monthly rates" />
            <Row to="/teams" icon={<IconTeams />} title="Teams" hint="Create teams, set leads, add members" />
            <Row to="/approvals" icon={<IconManage />} title="People" hint="Approve sign-ups, promote, change roles" />
          </div>
        </div>
      )}
    </section>
  );
}
