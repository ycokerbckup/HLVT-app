// App lock: after signing in once, the person can require Face ID / Touch ID / device passcode to open the app.
// This uses the phone's own passkey check (WebAuthn, platform authenticator). It guards the screen on this device;
// the sign-in session itself is still kept by Supabase as before.
const KEY = 'hlvt.lock.';
const enc = (u8) => btoa(String.fromCharCode(...new Uint8Array(u8)));
const dec = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const rnd = (n) => crypto.getRandomValues(new Uint8Array(n));

export async function lockSupported() {
  try { return !!window.PublicKeyCredential && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()); } catch { return false; }
}
export const lockEnabled = (uid) => { try { return !!localStorage.getItem(KEY + uid); } catch { return false; } };

export async function enableLock(uid, name) {
  const cred = await navigator.credentials.create({
    publicKey: {
      challenge: rnd(32), rp: { name: 'HLVT', id: location.hostname },
      user: { id: new TextEncoder().encode(uid), name: name || 'HLVT member', displayName: name || 'HLVT member' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
      timeout: 60000,
    },
  });
  if (!cred) throw new Error('cancelled');
  localStorage.setItem(KEY + uid, enc(cred.rawId));
}

export async function unlockWithDevice(uid) {
  const id = dec(localStorage.getItem(KEY + uid));
  const res = await navigator.credentials.get({
    publicKey: { challenge: rnd(32), rpId: location.hostname, allowCredentials: [{ type: 'public-key', id }], userVerification: 'required', timeout: 60000 },
  });
  if (!res) throw new Error('cancelled');
}

export function disableLock(uid) { try { localStorage.removeItem(KEY + uid); } catch { /* ignore */ } }
