// Runs only inside the Capacitor store apps. The browser/PWA never loads these plugins.
import { Capacitor } from '@capacitor/core';

export const isNative = Capacitor.isNativePlatform();

export async function initNative() {
  if (!isNative) return;
  document.documentElement.classList.add('native', `native-${Capacitor.getPlatform()}`);
  const [{ StatusBar, Style }, { SplashScreen }, { App }] = await Promise.all([
    import('@capacitor/status-bar'), import('@capacitor/splash-screen'), import('@capacitor/app'),
  ]);
  const dark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  try { await StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light }); } catch { /* not supported */ }
  App.addListener('backButton', ({ canGoBack }) => { if (canGoBack) history.back(); else App.exitApp(); });
  await SplashScreen.hide();
}

// Call after sign-in. Sends the device token to Supabase so the server can push to it.
// Backend half (device_tokens table + FCM/APNs sender edge function) is in HANDOVER.md, not built yet.
export async function registerPush(onToken) {
  if (!isNative) return;
  const { PushNotifications } = await import('@capacitor/push-notifications');
  const perm = await PushNotifications.requestPermissions();
  if (perm.receive !== 'granted') return;
  await PushNotifications.addListener('registration', (t) => onToken?.(t.value, Capacitor.getPlatform()));
  await PushNotifications.register();
}
