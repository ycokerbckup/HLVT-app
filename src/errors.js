// Turns system errors into plain language. Raw messages are never shown to users.
const MAP = [
  [/invalid login credentials/i, 'Email or password is not correct.'],
  [/already registered|already been registered/i, 'An account with this email already exists. Try signing in.'],
  [/email not confirmed/i, 'Please confirm your email first, then sign in.'],
  [/password should be at least|weak password/i, 'Choose a longer password (at least 8 characters).'],
  [/valid email|invalid email/i, 'Enter a valid email address.'],
  [/rate limit|too many requests|over_email_send_rate_limit/i, 'Too many attempts. Please wait a minute and try again.'],
  [/failed to fetch|network|load failed/i, 'No connection. Check your internet and try again.'],
  [/not_allowed|permission denied|row-level security/i, 'You do not have permission to do that.'],
  [/assimilation_members_cannot_join_teams/i, 'Promote this member before adding them to a team.'],
];

export function friendly(err) {
  const raw = (err && (err.message || String(err))) || '';
  for (const [re, text] of MAP) if (re.test(raw)) return text;
  return 'Something went wrong. Please try again.';
}
