import { useState } from 'react';
import { useAuth } from '../auth';
import { supabase } from '../supabase';
import { friendly } from '../errors';
import Avatar from './Avatar';
import Sheet from './Sheet';
import ImageCropper from './ImageCropper';

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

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
  const [crop, setCrop] = useState(false);
  const [pic, setPic] = useState(null);
  async function savePic() {
    setBusy(true); setMsg('');
    try {
      const blob = await pic();
      const path = `${profile.id}/avatar-${Date.now()}.jpg`;
      const up = await supabase.storage.from('avatars').upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000' });
      if (up.error) throw up.error;
      const old = profile.avatar_path;
      await call({ p_avatar: path });
      if (old) supabase.storage.from('avatars').remove([old]);
      setCrop(false);
    } catch (err) { setMsg(friendly(err)); }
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
          <button type="button" className="btn sm ghost" onClick={() => { setMsg(''); setPic(null); setCrop(true); }}>{profile.avatar_path ? 'Change picture' : 'Add a picture'}</button>
          {profile.avatar_path && <button type="button" className="link-btn" disabled={busy} onClick={dropPic}>Remove picture</button>}
        </div>
      </div>
      <Sheet open={crop} onClose={() => setCrop(false)} title="Profile picture" footer={<button className="btn" disabled={busy || typeof pic !== 'function'} onClick={savePic}>{busy ? 'Saving...' : 'Use this picture'}</button>}>
        <ImageCropper onChange={(v) => setPic(() => v)} w={260} h={260} outW={256} outH={256} round />
        {msg && <p className="msg" role="alert">{msg}</p>}
      </Sheet>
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
