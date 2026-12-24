import { useEffect, useState } from 'react';
import { supabase } from '../supabase';
import { friendly } from '../errors';
import SkillPicker from '../components/SkillPicker';
import { getTheme, setTheme } from '../theme';
import { IconEye, IconEyeOff, IconSun, IconMoon } from '../components/icons';

const COPY = {
  signin: { eyebrow: 'Harvesters Lekki Videography Team', lines: ['Welcome', 'back'], lede: 'Rosters, gear, dues and the crew chat. Everything behind the lens, in one place.' },
  signup: { eyebrow: 'New crew member', lines: ['Join the', 'crew'], lede: 'Make an account and the HOD will approve you. Then your first call time is a tap away.' },
  forgot: { eyebrow: 'Locked out?', lines: ['Reset', 'it'], lede: 'Enter your email and we will send a link to choose a new password.' },
};

function strength(p) {
  let s = 0;
  if (p.length >= 8) s++;
  if (/[a-z]/.test(p) && /[A-Z]/.test(p)) s++;
  if (/\d/.test(p)) s++;
  if (/[^A-Za-z0-9]/.test(p) || p.length >= 12) s++;
  return s;
}

export function PasswordField({ label = 'Password', value, onChange, autoComplete, minLength, hint }) {
  const [show, setShow] = useState(false);
  return (
    <label className="afield">
      <span>{label}</span>
      <span className="apass">
        <input type={show ? 'text' : 'password'} value={value} onChange={onChange} autoComplete={autoComplete} minLength={minLength} required />
        <button type="button" className="eye" aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show} onClick={() => setShow(!show)}>
          {show ? <IconEyeOff /> : <IconEye />}
        </button>
      </span>
      {hint}
    </label>
  );
}

export function AuthFrame({ eyebrow, lines, lede, children }) {
  const [theme, setThemeState] = useState(getTheme());
  const dark = theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  return (
    <div className="auth2">
      <div className="orb o1" aria-hidden="true" /><div className="orb o2" aria-hidden="true" />
      <div className="astrip" aria-hidden="true">{Array.from({ length: 14 }).map((_, i) => <i key={i} />)}</div>
      <header className="atop">
        <span className="rec"><b /> REC</span>
        <button type="button" className="atheme" aria-label={dark ? 'Switch to light' : 'Switch to dark'} onClick={() => { const n = dark ? 'light' : 'dark'; setTheme(n); setThemeState(n); }}>
          {dark ? <IconSun /> : <IconMoon />}
        </button>
      </header>
      <section className="ahero">
        <p className="aeyebrow">{eyebrow}</p>
        <h1 className={`abig${lines.some((l) => l.length > 7) ? " long" : ""}`}>{lines.map((l, i) => <span key={l}>{l}{i === lines.length - 1 && <em>.</em>}</span>)}</h1>
        <p className="alede">{lede}</p>
      </section>
      {children}
      <div className="legal-links"><a className="link-btn" href="/terms">Terms</a><a className="link-btn" href="/privacy">Privacy policy</a></div>
    </div>
  );
}

export default function AuthPage() {
  const [mode, setMode] = useState('signin');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [ok, setOk] = useState('');
  const [form, setForm] = useState({ full_name: '', phone: '', email: '', password: '' });
  const [params, setParams] = useState([]);
  const [skills, setSkills] = useState({});
  useEffect(() => { if (mode === 'signup' && params.length === 0) supabase.rpc('signup_skill_params').then(({ data }) => setParams(data || [])); }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const go = (m) => { setMode(m); setMsg(''); setOk(''); };

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setMsg(''); setOk('');
    try {
      if (mode === 'signup') {
        if (form.full_name.trim().length < 2) throw Object.assign(new Error('Enter your full name.'), { plain: true });
        const { data, error } = await supabase.auth.signUp({
          email: form.email.trim(), password: form.password,
          options: { data: { full_name: form.full_name.trim(), phone: form.phone.trim(), skills } },
        });
        if (error) throw error;
        if (!data.session) setOk('Account created. Check your email to confirm, then sign in.');
      } else if (mode === 'forgot') {
        const { error } = await supabase.auth.resetPasswordForEmail(form.email.trim(), { redirectTo: `${window.location.origin}/reset` });
        if (error) throw error;
        setOk('If that email has an account, a reset link is on its way. Check your inbox and spam.');
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: form.email.trim(), password: form.password });
        if (error) throw error;
      }
    } catch (err) {
      setMsg(err.plain ? err.message : friendly(err));
    } finally {
      setBusy(false);
    }
  }

  const c = COPY[mode];
  const sc = strength(form.password);
  return (
    <AuthFrame {...c}>
      <form className="acard" onSubmit={submit}>
        <h2>{mode === 'signin' ? 'Sign in' : mode === 'signup' ? 'Create your account' : 'Reset password'}</h2>
        {mode === 'signup' && (
          <>
            <label className="afield"><span>Full name</span><input value={form.full_name} onChange={set('full_name')} autoComplete="name" required /></label>
            <label className="afield"><span>Phone</span><input value={form.phone} onChange={set('phone')} inputMode="tel" autoComplete="tel" /></label>
            {params.length > 0 && (
              <fieldset className="afield skills-set"><legend>Your skills</legend>
                <p className="hint">Tap what fits you. You can change this later in your profile.</p>
                <SkillPicker params={params} value={skills} onChange={setSkills} />
              </fieldset>
            )}
          </>
        )}
        <label className="afield"><span>Email</span><input type="email" value={form.email} onChange={set('email')} autoComplete="email" inputMode="email" autoCapitalize="none" required /></label>
        {mode !== 'forgot' && (
          <PasswordField value={form.password} onChange={set('password')} minLength={8}
            autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
            hint={mode === 'signup' && (
              <span className="meter" data-s={sc} aria-live="polite"><i /><i /><i /><i /><small>{['At least 8 characters', 'Weak', 'Okay', 'Good', 'Strong'][form.password ? sc || 1 : 0]}</small></span>
            )} />
        )}
        {msg && <p className="amsg err" role="alert">{msg}</p>}
        {ok && <p className="amsg ok" role="status">{ok}</p>}
        <button className="abtn" disabled={busy}>
          <span>{busy ? 'Please wait...' : mode === 'signin' ? 'Sign in' : mode === 'signup' ? 'Create account' : 'Send reset link'}</span>
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
        </button>
        {mode === 'signup' && <p className="ahint">New accounts are reviewed by the HOD before access is given.</p>}
        <p className="aswitch">
          {mode === 'signin' ? <>New here? <button type="button" className="alink" onClick={() => go('signup')}>Create an account</button></> : <>Have an account? <button type="button" className="alink" onClick={() => go('signin')}>Sign in</button></>}
        </p>
        {mode === 'signin' && <p className="aswitch">Forgot your password? <button type="button" className="alink" onClick={() => go('forgot')}>Reset it</button></p>}
      </form>
    </AuthFrame>
  );
}
