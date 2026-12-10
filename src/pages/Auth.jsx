import { useState } from 'react';
import { supabase } from '../supabase';
import { friendly } from '../errors';

export default function AuthPage() {
  const [mode, setMode] = useState('signin');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [form, setForm] = useState({ full_name: '', phone: '', email: '', password: '' });
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setMsg('');
    try {
      if (mode === 'signup') {
        if (form.full_name.trim().length < 2) throw Object.assign(new Error('Enter your full name.'), { plain: true });
        const { data, error } = await supabase.auth.signUp({
          email: form.email.trim(), password: form.password,
          options: { data: { full_name: form.full_name.trim(), phone: form.phone.trim() } },
        });
        if (error) throw error;
        if (!data.session) setMsg('Account created. Check your email to confirm, then sign in.');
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

  return (
    <div className="auth">
      <div className="auth-brand">
        <div className="brand"><span className="brandmark" role="img" aria-label="HLVT" style={{ width: 72, height: 72, margin: '0 auto' }} /></div>
        <p className="tag">Harvesters Lekki Videography Team</p>
      </div>
      <form className="card stack" onSubmit={submit}>
        <h1>{mode === 'signin' ? 'Welcome back' : 'Join the team'}</h1>
        {mode === 'signup' && (
          <>
            <label>Full name<input value={form.full_name} onChange={set('full_name')} autoComplete="name" required /></label>
            <label>Phone<input value={form.phone} onChange={set('phone')} inputMode="tel" autoComplete="tel" /></label>
          </>
        )}
        <label>Email<input type="email" value={form.email} onChange={set('email')} autoComplete="email" required /></label>
        <label>Password
          <input type="password" value={form.password} onChange={set('password')} minLength={8}
            autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} required />
        </label>
        {msg && <p className="msg" role="alert">{msg}</p>}
        <button className="btn" disabled={busy}>{busy ? 'Please wait...' : mode === 'signin' ? 'Sign in' : 'Create account'}</button>
        <button type="button" className="btn ghost" onClick={() => { setMode(mode === 'signin' ? 'signup' : 'signin'); setMsg(''); }}>
          {mode === 'signin' ? 'New here? Create an account' : 'Have an account? Sign in'}
        </button>
        {mode === 'signup' && <p className="hint">New accounts are reviewed by the HOD before access is given.</p>}
        <div className="legal-links"><a className="link-btn" href="/terms">Terms</a><a className="link-btn" href="/privacy">Privacy policy</a></div>
      </form>
    </div>
  );
}
