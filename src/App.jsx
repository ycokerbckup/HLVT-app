import { useState } from 'react';
import { Routes, Route, Navigate, NavLink } from 'react-router-dom';
import { useAuth, ROLE_LABEL } from './auth';
import { APP_ENV, configured } from './supabase';
import { getTheme, setTheme } from './theme';
import AuthPage from './pages/Auth';
import Pending from './pages/Pending';
import Home from './pages/Home';
import Approvals from './pages/Approvals';
import News from './pages/News';
import Teams from './pages/Teams';
import Calendar from './pages/Calendar';
import Sheet from './components/Sheet';
import { IconHome, IconNews, IconCalendar, IconTeams, IconPeople, IconMonitor, IconSun, IconMoon } from './components/icons';

function Loading() {
  return <div className="center"><div className="spinner" role="status" aria-label="Loading" /></div>;
}

function Shell() {
  const { isAdmin, profile, signOut } = useAuth();
  const [acct, setAcct] = useState(false);
  const [theme, setThemeState] = useState(getTheme());
  const initials = (profile.full_name || profile.email || '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  return (
    <div className="shell">
      {APP_ENV !== 'production' && <div className="envbar">Staging build. Test data only.</div>}
      <header className="topbar">
        <span className="brandmark">HLVT</span>
        <button className="avatar" onClick={() => setAcct(true)} aria-label="Account">{initials}</button>
      </header>
      <main className="page">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/news" element={<News />} />
          <Route path="/calendar" element={<Calendar />} />
          {isAdmin && <Route path="/teams" element={<Teams />} />}
          {isAdmin && <Route path="/approvals" element={<Approvals />} />}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <nav className="nav" aria-label="Main">
        <NavLink to="/" end><IconHome /><span>Home</span></NavLink>
        <NavLink to="/news"><IconNews /><span>News</span></NavLink>
        <NavLink to="/calendar"><IconCalendar /><span>Calendar</span></NavLink>
        {isAdmin && <NavLink to="/teams"><IconTeams /><span>Teams</span></NavLink>}
        {isAdmin && <NavLink to="/approvals"><IconPeople /><span>People</span></NavLink>}
      </nav>
      <Sheet open={acct} onClose={() => setAcct(false)} title="Account">
        <div className="stack">
          <div>
            <strong>{profile.full_name}</strong>
            <p className="hint">{profile.email}</p>
          </div>
          <div className="meta"><span className="chip">{ROLE_LABEL[profile.role]}</span></div>
          <div className="between">
            <div className="seg" role="group" aria-label="Appearance">
              {[['system', 'Match device', <IconMonitor />], ['light', 'Light', <IconSun />], ['dark', 'Dark', <IconMoon />]].map(([k, v, ic]) => (
                <button key={k} type="button" aria-label={v} title={v} aria-pressed={theme === k} onClick={() => { setTheme(k); setThemeState(k); }}>{ic}</button>
              ))}
            </div>
            <button className="link-btn" onClick={signOut}>Sign out</button>
          </div>
        </div>
      </Sheet>
    </div>
  );
}

export default function App() {
  const { session, profile, loading, signOut } = useAuth();
  if (!configured)
    return (
      <div className="center"><div className="card narrow">
        <h1>Setup needed</h1>
        <p>This build is missing its connection settings. Add the environment variables in Vercel, then redeploy.</p>
      </div></div>
    );
  if (loading) return <Loading />;
  if (!session) return <AuthPage />;
  if (!profile) return <Loading />;
  if (profile.status === 'pending') return <Pending profile={profile} />;
  if (profile.status === 'suspended')
    return (
      <div className="center"><div className="card narrow stack">
        <h1>Account on hold</h1>
        <p>Your access is paused. Please contact the HOD.</p>
        <button className="btn ghost" onClick={signOut}>Sign out</button>
      </div></div>
    );
  return <Shell />;
}
