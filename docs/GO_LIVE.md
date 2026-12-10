# HLVT go-live runbook

Everything here is a dashboard action the owner must do. The code is ready. Tick each box in order.

## 1. Supabase (the project that will be production)
- [ ] Rename the project to `hlvt-prod` (Project settings > General).
- [ ] Upgrade to **Pro** (free projects pause after a week of inactivity and have no real backups). Turn on daily backups.
- [ ] Empty the `avatars` and `event-images` buckets (3 leftover test files; Supabase blocks deleting them with SQL).
- [ ] Authentication > SMTP: add your own email provider (Resend, Brevo, Postmark, SES). The built-in sender allows only a few emails an hour, which breaks sign-ups for 50+ users.
- [ ] Authentication > URL configuration: set Site URL to the live web address and add it to Redirect URLs.
- [ ] Authentication > Sign in: minimum password length 8 or more, turn on leaked-password protection, keep email confirmation on.
- [ ] Edge functions > Secrets: set `PAYSTACK_SECRET_KEY` to the **live** key (replace the test key).
- [ ] Paystack dashboard: set the live webhook URL to the `paystack-webhook` function URL, and confirm the account limit.
- [ ] Settings > API: copy the URL and the **publishable** key. Never share the service-role key.

## 2. Vercel (production)
- [ ] Production environment variables: `VITE_APP_ENV=production`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPPORT_EMAIL` (your real support address).
- [ ] Production branch = `main`. Add the live domain. Redeploy after setting variables.
- [ ] Preview/staging deployments keep `VITE_APP_ENV=staging` and should point at a separate test Supabase project when you have one.

## 3. GitHub
- [ ] Repo is private (done by the assistant if the token allowed it). Check Vercel still has access.
- [ ] **Revoke the personal access token that was pasted in chat.** Create a fresh one only when needed.
- [ ] Add the store-listing person as a collaborator, give them `HANDOVER.md`, the publishable key and nothing else.

## 4. Content and accounts
- [ ] Sign up your own account on the live app, then promote it in the SQL editor:
  `update public.profiles set status = 'active', role = 'hod', is_dev = true where email = 'YOUR EMAIL';`
  `is_dev = true` makes it the hidden, read-only maintenance account: invisible to everyone, excluded from counts and exports, cannot post or move money, activity cleared hourly. Skip `is_dev` for a normal visible HOD account.
- [ ] Sign up the real HOD (a normal visible account) and promote with the same statement but **without** `is_dev`.
- [ ] Create a normal pre-approved member account for Apple and Google reviewers (do not give them the developer account).
- [ ] Replace the placeholder onboarding steps with the real guidelines.
- [ ] Have the privacy policy and terms (`/privacy`, `/terms`) reviewed by your legal adviser before store submission.

## 5. Smoke test on the live site (10 minutes)
1. Sign up, get approved, finish the details form, see the tour.
2. Post an announcement, then check it clears after 48 hours.
3. Send a chat message from two accounts: see read ticks, edit and delete windows.
4. Create an event, roster someone, check in.
5. Pay NGN 100 with Give and confirm it appears in the ledger.
6. Request and approve a withdrawal with two different accounts.
7. Export members as CSV. Confirm the developer account is absent.
8. Submit a ticket and resolve it.
9. Delete a test account in More.
10. Open the site at phone width and at desktop width.

## 6. Still not done
- Push notifications (needs Firebase and an Apple APNs key; see `HANDOVER.md`).
- Native iOS and Android projects (generate with Capacitor on the store person's machines).
