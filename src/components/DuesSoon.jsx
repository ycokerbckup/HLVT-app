import { Link } from 'react-router-dom';
import { useAuth } from '../auth';
import PageHead from './PageHead';

export default function DuesSoon() {
  const { isAdmin } = useAuth();
  return (
    <section className="stack-lg soon">
      <PageHead title="Dues" />
      <div className="soon-art" aria-hidden="true">
        <svg viewBox="0 0 280 230" width="100%" height="100%">
          <circle className="soon-glow" cx="140" cy="130" r="96" />
          {/* ground and hazard tape */}
          <rect className="c-ground" x="16" y="196" width="248" height="10" rx="5" />
          <g className="c-tape">
            <rect x="16" y="208" width="248" height="12" rx="3" />
            <path d="M28 208l10 12M52 208l10 12M76 208l10 12M100 208l10 12M124 208l10 12M148 208l10 12M172 208l10 12M196 208l10 12M220 208l10 12M244 208l10 12" />
          </g>
          {/* scaffold / building going up */}
          <g className="c-frame">
            <path d="M70 196V96M130 196V96M70 146h60M70 121h60M70 171h60M70 196l60-50M70 146l60-50" />
          </g>
          <rect className="c-floor f1" x="64" y="168" width="72" height="9" rx="2" />
          <rect className="c-floor f2" x="64" y="143" width="72" height="9" rx="2" />
          <rect className="c-floor f3" x="64" y="118" width="72" height="9" rx="2" />
          <rect className="c-floor f4" x="64" y="93" width="72" height="9" rx="2" />
          {/* tower crane */}
          <g className="c-crane">
            <path className="c-mast" d="M196 196V48M214 196V48M196 76l18-12M196 104l18-12M196 132l18-12M196 160l18-12M196 188l18-12M196 62l18 14M196 90l18 14M196 118l18 14M196 146l18 14M196 174l18 14" />
            <rect className="c-cab" x="190" y="40" width="30" height="14" rx="3" />
            <g className="c-jib">
              <path className="c-arm" d="M92 42h160M92 42l56-30 56 30M205 42V22M205 22l-8-10h16z" />
              <rect className="c-counter" x="228" y="43" width="22" height="12" rx="2" />
              <g className="c-trolley">
                <rect x="104" y="42" width="12" height="6" rx="2" />
                <path className="c-rope" d="M110 48v38" />
                <g className="c-load">
                  <path className="c-hook" d="M110 86v6" />
                  <rect className="c-block" x="95" y="92" width="30" height="16" rx="3" />
                  <path className="c-bandline" d="M95 100h30" />
                </g>
              </g>
            </g>
          </g>
          {/* hard hat */}
          <g transform="translate(56 16)"><g className="c-hat">
            <path d="M22 70a22 22 0 0144 0z" />
            <rect x="16" y="68" width="56" height="7" rx="3.5" />
            <path className="c-hat-ridge" d="M44 48v20" />
          </g></g>
          <g className="soon-spark s1"><path d="M240 118l3 8 8 3-8 3-3 8-3-8-8-3 8-3z" /></g>
          <g className="soon-spark s2"><path d="M150 72l2.5 6 6 2.5-6 2.5-2.5 6-2.5-6-6-2.5 6-2.5z" /></g>
          <g className="soon-spark s3"><path d="M30 116l2.5 6 6 2.5-6 2.5-2.5 6-2.5-6-6-2.5 6-2.5z" /></g>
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
