export const TYPES = { service: 'Service', shoot: 'Shoot', rehearsal: 'Rehearsal', meeting: 'Meeting', other: 'Other' };
export const REMIND = [
  { m: 10080, l: '1 week' }, { m: 1440, l: '1 day' }, { m: 120, l: '2 hours' }, { m: 60, l: '1 hour' }, { m: 30, l: '30 min' },
];
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const pad = (n) => String(n).padStart(2, '0');
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const toInput = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return `${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
export const fmtTime = (iso) => new Date(iso).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true });
export const fmtDay = (iso) => new Date(iso).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
export const fmtStamp = (iso) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

// Accepts "6.4474, 3.4723" or a long Google Maps link. Short links (maps.app.goo.gl) cannot be read.
export function parseCoords(text) {
  let t = (text || '').trim();
  try { t = decodeURIComponent(t); } catch { /* keep raw */ }
  const pats = [
    /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/,
    /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/,
    /[?&](?:q|ll|query|destination)=(-?\d+(?:\.\d+)?)[, ](-?\d+(?:\.\d+)?)/,
    /^(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)$/,
  ];
  for (const re of pats) {
    const m = t.match(re);
    if (m) {
      const lat = Number(m[1]), lng = Number(m[2]);
      if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat: lat.toFixed(6), lng: lng.toFixed(6) };
    }
  }
  return null;
}

// The time window for one person's duty, mirroring private.duty_window in the database.
export function duty(event, nos = []) {
  const ss = (event.sessions || []).filter((s) => nos.includes(s.no)).sort((a, b) => a.no - b.no);
  const H = 3600e3;
  if (!ss.length) {
    const start = new Date(event.starts_at);
    return { call: start, opens: new Date(+start - 1.5 * H), closes: event.ends_at ? new Date(event.ends_at) : new Date(+start + 3 * H) };
  }
  const first = ss[0];
  const last = ss[ss.length - 1];
  const call = new Date(first.call_at || first.starts_at);
  return { call, opens: new Date(+call - H), closes: last.ends_at ? new Date(last.ends_at) : new Date(+new Date(last.starts_at) + 2 * H) };
}
