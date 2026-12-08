import { useEffect, useLayoutEffect, useState } from 'react';
import { useAuth } from '../auth';
import { supabase } from '../supabase';

// Bump TOUR_VERSION when you add steps. Each step's `since` is the version that introduced it:
// new users see every step, existing users only see steps newer than the version they last saw.
export const TOUR_VERSION = 1;
const STEPS = [
  { since: 1, target: 'nav-home', title: 'Home', body: 'Your next duty, what is coming up, and your dashboard if you lead a team.' },
  { since: 1, target: 'bell', title: 'Notifications', body: 'Duty reminders, birthdays and dues reminders arrive here. A number means something is new.' },
  { since: 1, target: 'nav-calendar', title: 'Calendar', body: 'Events and rosters. Ask for cover if you cannot serve, and check in when you arrive.' },
  { since: 1, target: 'nav-chat', title: 'Chat', body: 'Department, team and group channels. Tap New message to write to anyone directly.' },
  { since: 1, target: 'nav-more', title: 'More', body: 'Pay dues in Wallet, book gear, watch Learn videos and finish your Onboarding steps.' },
  { since: 1, target: 'avatar', title: 'Your profile', body: 'Add a picture and your birthday here. On your special day your picture turns into confetti for everyone.' },
];

export default function Tour() {
  const { profile, refresh } = useAuth();
  const seen = profile.tour_version || 0;
  const [steps, setSteps] = useState(null);
  const [i, setI] = useState(0);
  const [box, setBox] = useState(null);

  useEffect(() => {
    if (seen >= TOUR_VERSION) return;
    const t = setTimeout(() => setSteps(STEPS.filter((s) => s.since > seen && document.querySelector(`[data-tour="${s.target}"]`))), 700);
    return () => clearTimeout(t);
  }, [seen]);

  const step = steps?.[i];
  useLayoutEffect(() => {
    if (!step) return;
    const place = () => { const r = document.querySelector(`[data-tour="${step.target}"]`)?.getBoundingClientRect(); if (r) setBox({ top: r.top, left: r.left, w: r.width, h: r.height }); };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [step]);

  if (!steps || !steps.length || !step || !box) return null;
  async function done() { setSteps(null); await supabase.rpc('mark_tour_seen', { p_version: TOUR_VERSION }); refresh(); }
  const last = i === steps.length - 1;
  const below = box.top < window.innerHeight / 2;
  const cx = box.left + box.w / 2;
  const left = Math.min(Math.max(cx - 150, 12), window.innerWidth - 312);
  return (
    <div className="tour" role="dialog" aria-label="App tour">
      <div className="tour-ring" style={{ top: box.top - 6, left: box.left - 6, width: box.w + 12, height: box.h + 12 }} />
      <div className={below ? 'tour-tip below' : 'tour-tip above'} style={{ left, ...(below ? { top: box.top + box.h + 16 } : { bottom: window.innerHeight - box.top + 16 }) }}>
        <i className="tour-arrow" style={{ left: Math.min(Math.max(cx - left - 7, 14), 280) }} />
        <p className="label">{seen > 0 ? "What's new" : 'Quick tour'} · {i + 1} of {steps.length}</p>
        <strong>{step.title}</strong>
        <p className="hint">{step.body}</p>
        <div className="between">
          <button className="link-btn" onClick={done}>Skip</button>
          <button className="btn sm" onClick={() => (last ? done() : setI(i + 1))}>{last ? 'Done' : 'Next'}</button>
        </div>
      </div>
    </div>
  );
}
