import { Link } from 'react-router-dom';
import { useAuth } from '../auth';
import PageHead from './PageHead';

export default function DuesSoon() {
  const { isAdmin } = useAuth();
  return (
    <section className="stack-lg soon">
      <PageHead title="Dues" />
      <div className="soon-art" aria-hidden="true">
        <svg viewBox="0 0 240 220" width="100%" height="100%">
          <circle className="soon-glow" cx="120" cy="125" r="88" />
          <g className="soon-spark s1"><path d="M40 60l4 10 10 4-10 4-4 10-4-10-10-4 10-4z" /></g>
          <g className="soon-spark s2"><path d="M196 44l3 8 8 3-8 3-3 8-3-8-8-3 8-3z" /></g>
          <g className="soon-spark s3"><path d="M206 128l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" /></g>
          <g className="soon-spark s4"><path d="M30 138l2.5 6 6 2.5-6 2.5-2.5 6-2.5-6-6-2.5 6-2.5z" /></g>
          <rect className="soon-fill" x="86" y="118" width="68" height="70" rx="10" />
          <path className="soon-jar" d="M84 110h72v66a16 16 0 01-16 16h-40a16 16 0 01-16-16z" />
          <rect className="soon-lid" x="78" y="98" width="84" height="14" rx="7" />
          <g className="coin c1"><circle cx="120" cy="0" r="15" /><circle className="ring" cx="120" cy="0" r="10" /><text x="120" y="5" textAnchor="middle">₦</text></g>
          <g className="coin c2"><circle cx="120" cy="0" r="15" /><circle className="ring" cx="120" cy="0" r="10" /><text x="120" y="5" textAnchor="middle">₦</text></g>
          <g className="coin c3"><circle cx="120" cy="0" r="15" /><circle className="ring" cx="120" cy="0" r="10" /><text x="120" y="5" textAnchor="middle">₦</text></g>
        </svg>
      </div>
      <div className="stack soon-copy">
        <h2>Dues are on their way</h2>
        <p>We are finishing our payment set-up with Paystack. Once it is cleared, you will pay your monthly dues right here in a few taps.</p>
      </div>
      <ul className="soon-list">
        <li><b>Nothing is owed yet.</b> No dues are being counted until it opens.</li>
        <li><b>No reminders.</b> You will not hear from us about dues until then.</li>
        <li><b>You will see it here first.</b> The Dues button comes alive the moment it is ready.</li>
      </ul>
      {isAdmin && <p className="hint">HOD: dues open once the Paystack compliance pack is cleared and dues are switched on.</p>}
      <Link className="btn ghost" to="/wallet">Back to wallet</Link>
    </section>
  );
}
