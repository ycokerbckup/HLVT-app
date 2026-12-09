const naira = (k) => new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 }).format((k || 0) / 100);
const short = (k) => { const n = (k || 0) / 100; return n >= 1e6 ? `₦${+(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `₦${+(n / 1e3).toFixed(0)}k` : `₦${n}`; };
export const mshort = (m) => new Date(m + 'T12:00:00').toLocaleDateString('en-GB', { month: 'short' });
export const monthLabel = (m) => new Date(m + 'T12:00:00').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

// Received against expected, one pair of bars per month. Used on the Dues page and the admin dashboard.
// months: [{ month: 'YYYY-MM-01', paid_kobo, owing_kobo }]. Pass onSelect to make each month tappable.
export default function DuesChart({ months = [], selected, onSelect, hint = true }) {
  const rows = months.map((m) => ({ month: m.month, got: Number(m.paid_kobo) || 0, exp: (Number(m.paid_kobo) || 0) + (Number(m.owing_kobo) || 0) }));
  const top = Math.max(1, ...rows.map((r) => r.exp));
  return (
    <>
      <div className="gchart" role="img" aria-label="Dues received against expected for each month">
        <div className="gy"><span>{short(top)}</span><span>{short(top / 2)}</span><span>0</span></div>
        <div className="gplot">
          {rows.map((r) => {
            const bars = <span className="gbars"><i className="gb exp" style={{ height: `${(r.exp / top) * 100}%` }} /><i className="gb got" style={{ height: `${(r.got / top) * 100}%` }} /></span>;
            const label = `${monthLabel(r.month)}: received ${naira(r.got)} of ${naira(r.exp)}`;
            return onSelect ? (
              <button type="button" key={r.month} className={selected === r.month ? 'gcol on' : 'gcol'} aria-label={label} onClick={() => onSelect(r.month)}>{bars}<span className="hint">{mshort(r.month)}</span></button>
            ) : (
              <div key={r.month} className="gcol static" title={label}>{bars}<span className="hint">{mshort(r.month)}</span></div>
            );
          })}
        </div>
      </div>
      <p className="hint"><i className="dot paid" /> Received <i className="dot exp" /> Expected{hint && onSelect ? '. Tap a month to focus on it.' : ''}</p>
    </>
  );
}
