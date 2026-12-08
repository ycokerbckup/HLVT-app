import { useState } from 'react';
import { useAuth } from '../auth';
import { supabase } from '../supabase';
import { friendly } from '../errors';
import Avatar from './Avatar';

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// Shrinks a photo to a 256px square JPEG in the browser so uploads stay tiny.
function shrink(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const s = Math.min(img.width, img.height), c = document.createElement('canvas');
      c.width = c.height = 256;
      c.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 256, 256);
      URL.revokeObjectURL(url);
      c.toBlob((b) => (b ? resolve(b) : reject(new Error('image'))), 'image/jpeg', 0.85);
    };
    img.onerror = () => reject(new Error('image'));
    img.src = url;
  });
}

export default function ProfileEditor() {
  const { profile, refresh } = useAuth();
  const [month, setMonth] = useState(profile.birth_month || '');
  const [day, setDay] = useState(profile.birth_day || '');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  async function call(args) {
    const { error } = await supabase.rpc('set_my_profile', { p_avatar: null, p_month: month ? Number(month) : null, p_day: day ? Number(day) : null, p_clear_avatar: false, ...args });
    if (error) throw error;
    await refresh();
  }
  async function pick(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true); setMsg('');
    try {
      const blob = await shrink(file);
      const path = `${profile.id}/avatar-${Date.now()}.jpg`;
      const up = await supabase.storage.from('avatars').upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000' });
      if (up.error) throw up.error;
      const old = profile.avatar_path;
      await call({ p_avatar: path });
      if (old) supabase.storage.from('avatars').remove([old]);
    } catch (err) { setMsg(err.message === 'image' ? 'That file is not a picture we can read.' : friendly(err)); }
    setBusy(false);
  }
  async function dropPic() {
    setBusy(true); setMsg('');
    try { const old = profile.avatar_path; await call({ p_clear_avatar: true }); if (old) supabase.storage.from('avatars').remove([old]); } catch (err) { setMsg(friendly(err)); }
    setBusy(false);
  }
  async function saveBday() {
    setBusy(true); setMsg('');
    try { await call({}); setMsg('Saved.'); } catch (err) { setMsg(friendly(err)); }
    setBusy(false);
  }
  const days = Array.from({ length: 31 }, (_, i) => i + 1);
  return (
    <div className="stack">
      <div className="avatar-edit">
        <Avatar id={profile.id} name={profile.full_name} path={profile.avatar_path} />
        <div className="stack" style={{ gap: 6 }}>
          <label className="btn sm ghost" style={{ cursor: 'pointer' }}>
            {profile.avatar_path ? 'Change picture' : 'Add a picture'}
            <input type="file" accept="image/*" hidden disabled={busy} onChange={pick} />
          </label>
          {profile.avatar_path && <button type="button" className="link-btn" disabled={busy} onClick={dropPic}>Remove picture</button>}
        </div>
      </div>
      <div>
        <p className="label">Birthday</p>
        <p className="hint">Your team is reminded on the day so they can wish you well. No year is stored.</p>
      </div>
      <div className="bday-row">
        <select aria-label="Birth month" value={month} onChange={(e) => setMonth(e.target.value)}><option value="">Month</option>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select>
        <select aria-label="Birth day" value={day} onChange={(e) => setDay(e.target.value)}><option value="">Day</option>{days.map((d) => <option key={d} value={d}>{d}</option>)}</select>
      </div>
      <button type="button" className="btn sm ghost" disabled={busy || (!!month !== !!day)} onClick={saveBday}>Save birthday</button>
      {msg && <p className={msg === 'Saved.' ? 'msg ok' : 'msg'} role="status">{msg}</p>}
    </div>
  );
}
