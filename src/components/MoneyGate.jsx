import { useState } from 'react';
import { supabase } from '../supabase';
import { friendly } from '../errors';
import Sheet from './Sheet';
import { PasswordField } from '../pages/Auth';
import { lockSupported, lockEnabled, enableLock, unlockWithDevice } from '../lock';

// Every money moment (giving, paying dues, requesting, approving or confirming a withdrawal, naming a treasurer)
// asks the person to prove it is them: Face ID or the phone passcode where the device has it,
// otherwise their password. The server still checks permissions on its own.
let askPassword = null;

export async function confirmMoney(profile) {
  const uid = profile?.id;
  try {
    if (uid && (await lockSupported())) {
      const slot = lockEnabled(uid, 'lock') ? 'lock' : 'money';
      if (!lockEnabled(uid, slot)) await enableLock(uid, profile.full_name, slot);
      else await unlockWithDevice(uid, slot);
      return true;
    }
  } catch { return false; }
  return askPassword ? askPassword(profile?.email) : false;
}

export default function MoneyGate({ children }) {
  const [ask, setAsk] = useState(null);
  const [pw, setPw] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  askPassword = (email) => new Promise((resolve) => { setPw(''); setMsg(''); setAsk({ email, resolve }); });
  const close = (ok) => { ask?.resolve(ok); setAsk(null); };
  async function submit(e) {
    e.preventDefault();
    setBusy(true); setMsg('');
    const { error } = await supabase.auth.signInWithPassword({ email: ask.email, password: pw });
    setBusy(false);
    if (error) return setMsg(friendly(error));
    close(true);
  }
  return (
    <>
      {children}
      <Sheet open={!!ask} onClose={() => close(false)} title="Confirm it is you"
        footer={<button className="btn" form="mg-form" disabled={busy || pw.length < 8}>{busy ? 'Checking...' : 'Confirm'}</button>}>
        <form id="mg-form" className="stack" onSubmit={submit}>
          <p className="hint">This phone cannot use Face ID here, so enter your password to continue with this payment.</p>
          <PasswordField value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" />
          {msg && <p className="msg" role="alert">{msg}</p>}
        </form>
      </Sheet>
    </>
  );
}
