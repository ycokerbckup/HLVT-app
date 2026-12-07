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
  [/learning_posts_check|violates check constraint.*url/i, 'Add a valid link starting with http:// or https://, or write a note.'],
  [/gear_taken|inventory_open_idx/i, 'Someone has just taken this item.'],
  [/gear_unusable/i, 'This item is not available. It needs repair or has been retired.'],
  [/gear_missing/i, 'That item no longer exists.'],
  [/gear_bad_due/i, 'The return time must be in the future.'],
  [/gear_already_returned/i, 'This item has already been returned.'],
  [/gear_bad_condition/i, 'Pick the condition it came back in.'],
  [/inventory_tag_idx/i, 'Another item already uses that asset tag.'],
  [/chat_not_allowed/i, 'You cannot post in this channel.'],
  [/chat_empty/i, 'Type a message first.'],
  [/channels_name_idx/i, 'A channel with that name already exists.'],
  [/attendance_not_rostered/i, 'This person is not on the roster for this event.'],
  [/attendance_no_venue/i, 'This event has no venue pin yet, so check-in is off. Ask an admin to set the venue.'],
  [/attendance_done/i, 'You are already checked in.'],
  [/attendance_too_early/i, 'Check-in has not opened yet.'],
  [/attendance_closed/i, 'Check-in has closed for this event. Ask a lead to mark you.'],
  [/attendance_bad_location/i, 'Could not read your location. Try again.'],
  [/attendance_weak_gps/i, 'Your location is not accurate enough. Turn on precise location, step outside, then try again.'],
  [/attendance_too_far/i, 'You are not at the venue yet. Move closer and try again.'],
  [/attendance_bad_status/i, 'That is not a valid attendance status.'],
  [/roster_person_inactive/i, 'That person is not active yet. Approve their account first.'],
  [/roster_needs_service/i, 'Pick at least one service for this person.'],
  [/roster_bad_service/i, 'That service is not part of this event.'],
  [/duplicate key.*roster|roster_assignments_event_id_profile_id_key/i, 'That person is already on this roster.'],
  [/cover_past/i, 'This event has already started.'],
  [/cover_taken/i, 'Someone has already sorted this one.'],
  [/cover_own/i, 'You cannot cover your own slot.'],
  [/cover_already_on/i, 'You are already on this roster. Ask a lead to adjust it.'],
  [/cover_one_open_idx|cover_requests.*duplicate/i, 'You already asked for cover on this one.'],
];

export function friendly(err) {
  const raw = (err && (err.message || String(err))) || '';
  for (const [re, text] of MAP) if (re.test(raw)) return text;
  return 'Something went wrong. Please try again.';
}
