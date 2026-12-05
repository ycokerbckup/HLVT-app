import { Routes, Route, Navigate, NavLink } from 'react-router-dom';
import { useAuth } from './auth';
import { APP_ENV, configured } from './supabase';
import AuthPage from './pages/Auth';
import Pending from './pages/Pending';
import Home from './pages/Home';
import Approvals from './pages/Approvals';
import News from './pages/News';
import Teams from './pages/Teams';
import Calendar from './pages/Calendar';

function Shell() {
  const { isAdmin } = useAuth();
  return (
    <div className="shell">
      {APP_ENV !== 'production' && <div className="envbar">Staging build. Test data only.</div>}
      <main className="main">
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
        <NavLink to="/" end>Home</NavLink>
        <NavLink to="/news">News</NavLink>
        <NavLink to="/calendar">Events</NavLink>
        {isAdmin && <NavLink to="/teams">Teams</NavLink>}
        {isAdmin && <NavLink to="/approvals">People</NavLink>}
      </nav>
    </div>
  );
}

export default function App() {
  const { session, profile, loading, signOut } = useAuth();
  if (!configured)
    return (
      <div className="center card">
        <h1>Setup needed</h1>
        <p>This build is missing its connection settings. Add the environment variables in Vercel, then redeploy.</p>
      </div>
    );
  if (loading) return <div className="center"><div className="spinner" aria-label="Loading" /></div>;
  if (!session) return <AuthPage />;
  if (!profile) return <div className="center"><div className="spinner" aria-label="Loading" /></div>;
  if (profile.status === 'pending') return <Pending profile={profile} />;
  if (profile.status === 'suspended')
    return (
      <div className="center card">
        <h1>Account on hold</h1>
        <p>Your access is paused. Please contact the HOD.</p>
        <button className="btn ghost" onClick={signOut}>Sign out</button>
      </div>
    );
  return <Shell />;
}
