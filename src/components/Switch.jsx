export default function Switch({ on, label }) {
  return <span className={`sw${on ? ' on' : ''}`} role="switch" aria-checked={!!on} aria-label={label}><i /></span>;
}
