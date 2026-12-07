import { NavLink } from 'react-router-dom';

export default function ManageTabs() {
  const cls = ({ isActive }) => (isActive ? 'tab on' : 'tab');
  return (
    <nav className="tabs" aria-label="Manage">
      <NavLink to="/teams" className={cls}>Teams</NavLink>
      <NavLink to="/approvals" className={cls}>People</NavLink>
    </nav>
  );
}
