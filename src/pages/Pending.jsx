import { useAuth } from '../auth';

export default function Pending({ profile }) {
  const { refresh, signOut } = useAuth();
  return (
    <div className="center">
      <div className="card narrow stack">
        <h1>Awaiting approval</h1>
        <p>Thanks, {profile.full_name.split(' ')[0] || 'friend'}. The HOD or Assistant HOD will approve your account soon.</p>
        <button className="btn" onClick={refresh}>Check again</button>
        <button className="btn ghost" onClick={signOut}>Sign out</button>
      </div>
    </div>
  );
}
