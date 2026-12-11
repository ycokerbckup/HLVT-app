import { useEffect, useState } from 'react';
import { supabase } from '../supabase';
import { friendly } from '../errors';
import { AuthFrame, PasswordField } from './Auth';

// Opened from the link in the reset email. Supabase turns the link into a short recovery session.
export default function Reset() {
  const [ready, setReady] = useState(false);
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [done, setDone] = useState(false);
  const [late, setLate] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { if (data.session) setReady(true); });
    const { data: sub } = supabase.auth.onAuthStateChange((e, s) => { if (e === 'PASSWORD_RECOVERY' || s) setReady(true); });
    const t = setTimeout(() => setLate(true), 4000);
    return () => { sub.subscription.unsubscribe(); clearTimeout(t); };
  }, []);

  async function submit(e) {
    e.preventDefault();
    setMsg('');
    if (pw !== pw2) return setMsg('The two passwords do not match.');
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) return setMsg(friendly(error));
    setDone(true);
    setTimeout(() => { window.location.replace('/'); }, 1400);
  }

  return (
    <AuthFrame eyebrow="Almost there" lines={['New', 'password']} lede="Choose something you will remember. At least 8 characters.">
      <form className="acard" onSubmit={submit}>
        <h2>Choose a new password</h2>
        {!ready && late && <p className="amsg" role="status">This link may have expired. Go back and request a new reset email.</p>}
        <PasswordField label="New password" value={pw} onChange={(e) => setPw(e.target.value)} minLength={8} autoComplete="new-password" />
        <PasswordField label="Repeat it" value={pw2} onChange={(e) => setPw2(e.target.value)} minLength={8} autoComplete="new-password" />
        {msg && <p className="amsg err" role="alert">{msg}</p>}
        {done && <p className="amsg ok" role="status">Password changed. Taking you in...</p>}
        <button className="abtn" disabled={busy || done || !ready}><span>{busy ? 'Saving...' : 'Save password'}</span></button>
        <p className="aswitch"><a className="alink" href="/">Back to sign in</a></p>
      </form>
    </AuthFrame>
  );
}
