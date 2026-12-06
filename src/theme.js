// Theme: 'system' follows the phone, 'light' and 'dark' are the person's own choice.
const KEY = 'hlvt-theme';
export function getTheme() {
  try { return localStorage.getItem(KEY) || 'system'; } catch { return 'system'; }
}
export function applyTheme(mode = getTheme()) {
  const root = document.documentElement;
  if (mode === 'light' || mode === 'dark') root.setAttribute('data-theme', mode);
  else root.removeAttribute('data-theme');
  const dark = mode === 'dark' || (mode === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0d0d0c' : '#f6f5f2');
}
export function setTheme(mode) {
  try { if (mode === 'system') localStorage.removeItem(KEY); else localStorage.setItem(KEY, mode); } catch { /* storage blocked: choice lasts for this visit only */ }
  applyTheme(mode);
}
