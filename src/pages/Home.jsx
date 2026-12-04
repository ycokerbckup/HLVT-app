import { useAuth, ROLE_LABEL } from '../auth';

export default function Home() {
  const { profile, signOut } = useAuth();
  return (
    <section>
      <p className="eyebrow">{ROLE_LABEL[profile.role]}</p>
      <h1 className="display">Hello, {profile.full_name.split(' ')[0] || 'there'}.</h1>
      <div className="card">
        <p>Your account is active. Announcements, calendar, rosters and the rest arrive in the next batches.</p>
      </div>
      <button className="btn ghost" onClick={signOut}>Sign out</button>
    </section>
  );
}
