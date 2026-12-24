# HLVT: mobile app handover

Client: Harvesters Lekki Videography Team (Lota Okeke). Proposal HLVT-001. Product owner: Mr. Yemi.

## 1. Approach
The store apps are the existing React PWA wrapped with **Capacitor**. One codebase, one Supabase backend, one set of screens. Do not rewrite in React Native or Flutter unless the owner approves a change request.

- `capacitor.config.json`: app id `org.harvesters.hlvt`, name `HLVT`, `webDir: dist`.
- `src/native.js`: runs only inside the native shell (status bar, splash, Android back button, push registration helper). The web build never loads these plugins.
- Scripts: `npm run cap:sync`, `npm run cap:android`, `npm run cap:ios`.
- Platform projects are committed: `android/` (open in Android Studio) and `ios/App` (open `ios/App/App.xcworkspace` in Xcode on a Mac). Capacitor 9 needs Node 24 or newer.
- App icon and splash sources are in `assets/`. Regenerate all sizes with `npx capacitor-assets generate --android --ios --iconBackgroundColor '#0b0b0b' --splashBackgroundColor '#0b0b0b' --splashBackgroundColorDark '#0b0b0b'`.
- After any web change: `npm run cap:sync` (builds the web app and copies it into both projects).
- Already configured: Android permissions (internet, fine and coarse location, notifications), iOS usage strings (location, camera, photos), app id `org.harvesters.hlvt`, version 1.0 (build 1) on both platforms. Raise `versionCode` in `android/app/build.gradle` and the build number in Xcode for every store upload.
- The service worker is switched off inside the native apps (`src/main.jsx`). Updates ship through the stores.
- Not built or tested here: no Android SDK or Mac was available, so no APK/IPA has been produced. The first build, signing and real-device test are the handover developer's first tasks.

### Release steps
Android: Android Studio > Build > Generate Signed Bundle (AAB) with a new upload keystore. Keep the keystore and passwords outside the repo, enrol in Play App Signing, upload the AAB to an internal test track first.
iOS: set the team and signing in Xcode, Product > Archive, upload through Organizer, test with TestFlight first.

## 2. Environment
Copy `.env.example` to `.env.local`. Build variables:
`VITE_APP_ENV` (`staging` or `production`), `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`.
Only the publishable key ever goes in the app. Never ship the service-role key, `PAYSTACK_SECRET_KEY` or any push credential in the bundle.
Staging project: `jqrmmrapkbkjuwtxvnyt`. No production project exists yet. Create `hlvt-prod`, apply migrations `0001` onward in order, and only with the owner's approval.

## 3. Backend contract (do not change without the owner)
- Auth: Supabase email + password. No deep links are needed for sign-in. If email confirmation is on, the confirmation link opens in a browser. Add a universal link / app link later if wanted.
- All data access is guarded by Row Level Security. Writes go through `security definer` RPCs (`check_in`, `request_withdrawal`, `decide_withdrawal`, `create_ticket`, `set_dues`, `mark_attendance`, `react_message`, ...). Full list: `supabase/migrations/`.
- Money is stored in kobo. The wallet ledger is append-only. Withdrawals need a second approver (maker-checker).
- Storage buckets: `avatars` (public, 1 MB), `event-images` (public, 2 MB). The client resizes before upload.
- Edge functions: `youtube-sync`, `wallet-pay`, `paystack-webhook`.
- Scheduled jobs (pg_cron): weekly events, event reminders, dues reminders, celebrations, attendance reminders.
### Skills (migration 0038)
The HOD and assistant HOD set skill questions. Members answer at sign-up or in their profile. Levels: 0 not yet, 1 learning, 2 confident, 3 strong. Applied to the staging project.

### Tickets, feedback, announcements (0039, 0040)
The HOD or assistant HOD assigns gear tickets (`assign_ticket`); the assignee can update them. Any member can send feedback, read by the HOD and assistant HOD. Team leads post to their own teams and delete only their own posts; the assistant HOD also deletes leads' posts; the HOD deletes any. Announcements clear 48h after half the audience has read them.

## 4. Store requirements (checklist)
**Both stores**
- Privacy policy URL and support email. Not written yet.
- Screenshots: phone sizes, plus tablet if the app is offered on tablets.
- Test account for reviewers. Sign-up needs HOD approval, so supply a pre-approved account.

**Apple**
- In-app **account deletion** is built: More > Delete my account calls `delete_my_account()` (migration 0028). It erases personal details, disables sign-in and keeps wallet records.
- Payments: dues and giving are real-world payments to a church department, via Paystack. Confirm with Apple review which category applies (physical-goods/donation exemption) before submitting.
- Permission strings in `Info.plist`: Location (`NSLocationWhenInUseUsageDescription`, used for venue check-in), Camera and Photo Library (profile and event pictures, gear tickets), Notifications.
- Push: APNs key uploaded to Firebase or sent directly.

**Google Play**
- Data safety form (email, name, approximate and precise location, photos, financial info through Paystack).
- Target the current required API level. Declare `ACCESS_FINE_LOCATION` and `POST_NOTIFICATIONS`.
- Upload signing: use Play App Signing.

## 5. Push notifications
Browser / Home Screen push works (VAPID, `push-send` edge function, migration 0032). Native push in the store apps is **not wired yet**: `registerPush()` in `src/native.js` is not called anywhere, on purpose. On Android, registering for push without `google-services.json` crashes the app. To finish: create a Firebase project, add `google-services.json` to `android/app`, upload the APNs key to Firebase, call `registerPush` after sign-in with `register_device`, and add the FCM sender below.

### Native push detail (device registration built, sender not built)
Today notifications live in the `notifications` table and show in the in-app bell. For real push:
1. Done: table `device_tokens` and RPC `register_device` (migration 0028). The app registers the token after sign-in in the store apps.
2. Still to do: nothing on the client except testing on a real device.
3. Edge function triggered by inserts into `notifications` that sends via FCM (Android) and APNs through FCM (iOS). Keep Firebase credentials as edge-function secrets.
4. Remove tokens that FCM reports as invalid.

## 6. Native checks before first release
- Geolocation check-in: test in the shell. Browser geolocation works in Capacitor WebViews once the permission strings are set.
- CSV member export: `src/platform/saveFile.js` opens the native share sheet in the iOS/Android shell (`@capacitor/filesystem` + `@capacitor/share`) and downloads in the browser. After pulling this change run `npx cap sync` once. The file holds members' contact details, so it is cached only until the share sheet closes. Test Android's share sheet on a real device.
- Keyboard: `Keyboard.resize = body`. Test the chat composer on small iPhones and Android with the gesture bar.
- Safe areas: CSS uses `env(safe-area-inset-*)`. The `native` class on `<html>` is available for platform tweaks.
- Service worker: not verified inside the native shell. Decide whether to disable it there so updates ship only through store releases, and test it.
- Offline: the app shell caches, but data does not. Show a clear offline state before release.

## 7. Release flow
1. `npm run cap:sync`
2. Android: open in Android Studio, build a signed AAB.
3. iOS: open in Xcode, set the team and bundle id, archive, upload to TestFlight.
4. Always point release builds at the **production** Supabase project, never staging.

## 8. Known gaps owned by the owner
Real onboarding guideline text, Friday/Saturday training events, push delivery, production project creation, making the GitHub repo private, confirming Paystack plan limits.
