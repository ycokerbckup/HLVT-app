import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth';
import { lockEnabled, unlockWithDevice, disableLock } from '../lock';
import { AuthFrame } from '../pages/Auth';

const IDLE_LOCK_MS = 15 * 60 * 1000; // lock after 15 minutes without any touch, key press or scroll

export default function LockGate({ children }) {
  const { profile, signOut } = useAuth();
  const uid = profile?.id;
  const [locked, setLocked] = useState(() => !!uid && lockEnabled(uid));
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const lastActive = useRef(Date.now());

  useEffect(() => {
    if (!uid) return undefined;
    const touch = () => { lastActive.current = Date.now(); };
    const check = () => { if (lockEnabled(uid) && Date.now() - lastActive.current >= IDLE_LOCK_MS) setLocked(true); };
    const onVis = () => { if (!document.hidden) check(); };
    const events = ['pointerdown', 'keydown', 'touchstart', 'scroll'];
    events.forEach((e) => window.addEventListener(e, touch, { passive: true, capture: true }));
    document.addEventListener('visibilitychange', onVis);
    const timer = setInterval(check, 30 * 1000);
    return () => {
      events.forEach((e) => window.removeEventListener(e, touch, { capture: true }));
      document.removeEventListener('visibilitychange', onVis);
      clearInterval(timer);
    };
  }, [uid]);

  // unlocking counts as activity
  useEffect(() => { if (!locked) lastActive.current = Date.now(); }, [locked]);

  if (!locked || !uid) return children;

  async function unlock() {
    setBusy(true); setMsg('');
    try { await unlockWithDevice(uid); setLocked(false); }
    catch (e) {
      setMsg(e?.name === 'NotAllowedError' ? 'Face ID was cancelled or did not match. Please try again.' : 'Could not unlock. Try again, or sign out and use your password.');
    } finally { setBusy(false); }
  }
  async function useAnother() { disableLock(uid); await signOut(); setLocked(false); }

  return (
    <AuthFrame eyebrow="HLVT is locked" lines={['Welcome', 'back']} lede={profile?.full_name ? `Hi ${profile.full_name.split(' ')[0]}. Confirm it is you to open the app.` : 'Confirm it is you to open the app.'}>
      <div className="acard">
        <h2>Unlock</h2>
        <button className="abtn" onClick={unlock} disabled={busy} autoFocus>
          <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 8V6a2 2 0 012-2h2M16 4h2a2 2 0 012 2v2M20 16v2a2 2 0 01-2 2h-2M8 20H6a2 2 0 01-2-2v-2M9 10v1M15 10v1M12 10v3h-1M9 15c.9 1 1.9 1.5 3 1.5s2.1-.5 3-1.5" /></svg>
          <span>{busy ? 'Checking...' : 'Unlock with Face ID'}</span>
        </button>
        {msg && <p className="amsg err" role="alert">{msg}</p>}
        <p className="aswitch">Face ID not working? <button type="button" className="alink" onClick={useAnother}>Sign in with password</button></p>
      </div>
    </AuthFrame>
  );
}
