import { useState, useEffect, useCallback, lazy, Suspense } from 'react';
import { Routes, Route, Navigate, NavLink, useLocation, useMatch } from 'react-router-dom';
import { useAuth, ROLE_LABEL } from './auth';
import { APP_ENV, configured, supabase } from './supabase';
import { getTheme, setTheme } from './theme';
import AuthPage from './pages/Auth';
const Legal = lazy(() => import('./pages/Legal'));
import LockGate from './components/LockGate';
import MoneyGate from './components/MoneyGate';
const Reset = lazy(() => import('./pages/Reset'));
const Pending = lazy(() => import('./pages/Pending'));
const Home = lazy(() => import('./pages/Home'));
const Approvals = lazy(() => import('./pages/Approvals'));
const News = lazy(() => import('./pages/News'));
const Teams = lazy(() => import('./pages/Teams'));
const Calendar = lazy(() => import('./pages/Calendar'));
const Chat = lazy(() => import('./pages/Chat'));
const Thread = lazy(() => import('./pages/Thread'));
const More = lazy(() => import('./pages/More'));
const Tickets = lazy(() => import('./pages/Tickets'));
const Skills = lazy(() => import('./pages/Skills'));
const Feedback = lazy(() => import('./pages/Feedback'));
const Inventory = lazy(() => import('./pages/Inventory'));
const Learn = lazy(() => import('./pages/Learn'));
const Wallet = lazy(() => import('./pages/Wallet'));
const Dues = lazy(() => import('./pages/Dues'));
const Held = lazy(() => import('./pages/Held'));
import NotificationBell from './components/NotificationBell';
const Details = lazy(() => import('./pages/Details'));
const Tour = lazy(() => import('./components/Tour'));
const DmOpen = lazy(() => import('./pages/DmOpen'));
import ProfileEditor from './components/ProfileEditor';
import SkillsEditor from './components/SkillsEditor';
import { AvatarFace } from './components/Avatar';
import { CelebrationProvider } from './celebrate';
const Onboarding = lazy(() => import('./pages/Onboarding'));
import Sheet from './components/Sheet';
import { IconHome, IconNews, IconCalendar, IconChat, IconMore, IconMonitor, IconSun, IconMoon } from './components/icons';

function Loading() {
  return <div className="center"><div className="spinner" role="status" aria-label="Loading" /></div>;
}

function PageSkeleton() {
  return <div className="stack" aria-busy="true"><div className="skeleton" style={{ height: 120 }} /><div className="skeleton" style={{ height: 80 }} /><div className="skeleton" style={{ height: 80 }} /></div>;
}

function HeldShell() {
  const { profile, signOut } = useAuth();
  return (
    <div className="shell">
      {APP_ENV !== 'production' && <div className="envbar">Staging build. Test data only.</div>}
      <header className="topbar"><span className="brandmark" role="img" aria-label="HLVT" /><button className="link-btn" onClick={signOut}>Sign out</button></header>
      <main className="page">
        <Suspense fallback={<PageSkeleton />}>
        <Routes>
          <Route path="/" element={<Held />} />
          <Route path="/wallet" element={<Wallet />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </Suspense>
      </main>
    </div>
  );
}

function Shell() {
  const { isAdmin, profile, signOut } = useAuth();
  const [acct, setAcct] = useState(false);
  const [theme, setThemeState] = useState(getTheme());
  const { pathname } = useLocation();
  const inThread = useMatch('/chat/:id');
  const [unread, setUnread] = useState(0);
  const refresh = useCallback(async () => {
    const { data } = await supabase.rpc('chat_unread');
    setUnread((data || []).reduce((n, x) => n + Number(x.unread), 0));
  }, []);
  useEffect(() => { refresh(); const t = setTimeout(refresh, 900); return () => clearTimeout(t); }, [refresh, pathname]);
  // opening a page clears the notifications that point at it
  useEffect(() => {
    const base = pathname.replace(/\/$/, '') || '/';
    if (base === '/') return;
    supabase.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null).or(`link.eq.${base},link.like.${base}?*`).then(() => {});
  }, [pathname]);
  useEffect(() => { const t = setInterval(refresh, 45000); return () => clearInterval(t); }, [refresh]);
  const moreOn = ['/more', '/inventory', '/tickets', '/feedback', '/learn', '/wallet', '/dues', '/onboarding', '/teams', '/approvals'].some((p) => pathname.startsWith(p));
  if (inThread) return <Suspense fallback={<Loading />}><Thread /></Suspense>;
  return (
    <div className="shell">
      {APP_ENV !== 'production' && <div className="envbar">Staging build. Test data only.</div>}
      <header className="topbar">
        <span className="brandmark" role="img" aria-label="HLVT" />
        <span className="top-actions"><NotificationBell />
        <button className="avatar" data-tour="avatar" onClick={() => setAcct(true)} aria-label="Account"><AvatarFace id={profile.id} name={profile.full_name || profile.email} path={profile.avatar_path} /></button></span>
      </header>
      <main className="page">
        <Suspense fallback={<PageSkeleton />}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/news" element={<News />} />
          <Route path="/calendar" element={<Calendar />} />
          <Route path="/chat" element={<Chat />} />
          <Route path="/chat/dm/:pid" element={<DmOpen />} />
          <Route path="/more" element={<More />} />
          <Route path="/inventory" element={<Inventory />} />
          <Route path="/tickets" element={<Tickets />} />
          <Route path="/feedback" element={<Feedback />} />
          <Route path="/skills" element={<Skills />} />
          <Route path="/learn" element={<Learn />} />
          <Route path="/wallet" element={<Wallet />} />
          <Route path="/onboarding" element={<Onboarding />} />
          <Route path="/dues" element={<Dues />} />
          {isAdmin && <Route path="/teams" element={<Teams />} />}
          {isAdmin && <Route path="/approvals" element={<Approvals />} />}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </Suspense>
      </main>
      <Suspense fallback={null}><Tour /></Suspense>
      <nav className="nav" aria-label="Main">
        <NavLink to="/" end data-tour="nav-home"><IconHome /><span>Home</span></NavLink>
        <NavLink to="/news"><IconNews /><span>News</span></NavLink>
        <NavLink to="/calendar" data-tour="nav-calendar"><IconCalendar /><span>Calendar</span></NavLink>
        <NavLink to="/chat" data-tour="nav-chat"><IconChat /><span>Chat</span>{unread > 0 && <i className="count">{unread > 9 ? '9+' : unread}</i>}</NavLink>
        <NavLink to="/more" data-tour="nav-more" className={moreOn ? 'active' : ''}><IconMore /><span>More</span></NavLink>
      </nav>
      <Sheet open={acct} onClose={() => setAcct(false)} title="Account">
        <div className="stack">
          <div>
            <strong>{profile.full_name}</strong>
            <p className="hint">{profile.email}</p>
          </div>
          <div className="meta"><span className="chip">{ROLE_LABEL[profile.role]}</span></div>
          <ProfileEditor />
          <SkillsEditor />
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
  const { pathname } = useLocation();
  if (pathname === '/privacy' || pathname === '/terms') return <Suspense fallback={<Loading />}><Legal kind={pathname.slice(1)} /></Suspense>;
  if (pathname === '/reset') return <Suspense fallback={<Loading />}><Reset /></Suspense>;
  if (loading) return <Loading />;
  if (!session) return <AuthPage />;
  if (!profile) return <Loading />;
  if (profile.status === 'pending') return <Suspense fallback={<Loading />}><Pending profile={profile} /></Suspense>;
  return <LockGate><MoneyGate><CelebrationProvider><Suspense fallback={<Loading />}>{profile.status === 'suspended' ? <HeldShell /> : !profile.details_done_at ? <Details /> : <Shell />}</Suspense></CelebrationProvider></MoneyGate></LockGate>;
}
