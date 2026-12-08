import { supabase } from '../supabase';
import { useCelebrating } from '../celebrate';

export const initialsOf = (n) => (n || '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
export const avatarUrl = (path) => (path ? supabase.storage.from('avatars').getPublicUrl(path).data.publicUrl : null);

// The inside of any round avatar: confetti on a celebration day, else the picture, else initials.
export function AvatarFace({ id, name, path }) {
  const party = useCelebrating(id);
  if (party) return <span className="confetti" role="img" aria-label="Celebrating today">🎉</span>;
  const url = avatarUrl(path);
  return url ? <img src={url} alt="" loading="lazy" /> : initialsOf(name);
}

export default function Avatar({ id, name, path, me }) {
  return <span className={me ? 'initials me' : 'initials'} aria-hidden="true"><AvatarFace id={id} name={name} path={path} /></span>;
}
