const EMAIL = import.meta.env.VITE_SUPPORT_EMAIL;
const UPDATED = '10 December 2026';

const Contact = () => (EMAIL ? <a className="link-btn" href={`mailto:${EMAIL}`}>{EMAIL}</a> : <span>the HOD of the Harvesters Lekki Videography Team</span>);

function Privacy() {
  return (
    <>
      <h1>Privacy policy</h1>
      <p className="hint">Last updated {UPDATED}</p>
      <p>HLVT is the team app of the Harvesters Lekki Videography Team. This page explains what we collect, why, and the choices you have.</p>
      <h2>What we collect</h2>
      <ul>
        <li>Account details: your name, email, phone number and password (stored securely, never readable by us).</li>
        <li>Team details: your join date, birthday (day and month), role, teams, profile picture and attendance records.</li>
        <li>Location, only at the moment you check in to an event, to confirm you are at the venue. We do not track you in the background.</li>
        <li>Messages and announcements you send. Chats are deleted automatically after 48 hours unless saved. Announcements are deleted 48 hours after half of their audience has seen them.</li>
        <li>Payments: dues and gifts are processed by Paystack. We keep the amount, date and reference. We never see or store your card details.</li>
        <li>Tickets you submit, and a device token if you allow push notifications.</li>
      </ul>
      <h2>Why we use it</h2>
      <p>To run the team: scheduling, rosters, attendance, communication, gear, dues and celebrations. We do not sell your data and we do not show ads.</p>
      <h2>Who can see it</h2>
      <p>Team members see names, profile pictures and chats they are part of. Team leads and the HOD can see attendance, dues status and contact details needed to run the team.</p>
      <h2>Service providers</h2>
      <p>Supabase (database and sign-in, hosted in London), Vercel (web hosting), Paystack (payments) and Apple or Google push services if you turn on notifications.</p>
      <h2>Keeping and deleting your data</h2>
      <p>You can delete your account at any time in More, then Delete my account. This erases your personal details and signs you out for good. Payment records are kept in anonymised form because the department needs its accounts to balance.</p>
      <h2>Your rights</h2>
      <p>You may ask to see, correct or delete your data under the Nigeria Data Protection Act 2023. Contact <Contact /> and we will respond promptly.</p>
      <h2>Contact</h2>
      <p><Contact /></p>
    </>
  );
}

function Terms() {
  return (
    <>
      <h1>Terms of use</h1>
      <p className="hint">Last updated {UPDATED}</p>
      <p>HLVT is for members of the Harvesters Lekki Videography Team. By creating an account you agree to the following.</p>
      <ul>
        <li>New accounts are reviewed and approved by the HOD. Access can be paused or removed if the team rules are not followed.</li>
        <li>Keep your sign-in details private. You are responsible for activity on your account.</li>
        <li>Be respectful in chats and announcements. Do not post unlawful, abusive or misleading content.</li>
        <li>Check in only when you are actually present, and use team gear with care.</li>
        <li>Dues and gifts are real payments to the department and are handled by Paystack. Contact the HOD about any payment problem.</li>
        <li>Chats are removed after 48 hours and announcements 48 hours after half their audience has seen them, so keep anything important elsewhere.</li>
        <li>We may update the app and these terms from time to time. Continued use means you accept the changes.</li>
      </ul>
      <p>Questions: <Contact /></p>
    </>
  );
}

export default function Legal({ kind }) {
  return (
    <main className="legal">
      <a className="link-btn" href="/">Back to the app</a>
      {kind === 'terms' ? <Terms /> : <Privacy />}
    </main>
  );
}
