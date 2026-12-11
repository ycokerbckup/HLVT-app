import { supabase } from './supabase';
import { isNative } from './native';

const b64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=')), (c) => c.charCodeAt(0));
const buf = (a) => btoa(String.fromCharCode(...new Uint8Array(a)));

export const pushSupported = () => !isNative && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
export const isIosBrowser = () => /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.navigator.standalone;

export async function pushState() {
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  const reg = await navigator.serviceWorker.ready;
  return (await reg.pushManager.getSubscription()) ? 'on' : 'off';
}

export async function enablePush() {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return 'blocked';
  const { data: key } = await supabase.rpc('push_public_key');
  if (!key) throw new Error('Notifications are not set up on the server yet.');
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(key) }));
  const { error } = await supabase.rpc('save_push_subscription', {
    p_endpoint: sub.endpoint, p_p256dh: buf(sub.getKey('p256dh')), p_auth: buf(sub.getKey('auth')), p_ua: navigator.userAgent,
  });
  if (error) throw error;
  return 'on';
}

export async function disablePush() {
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  if (sub) { await supabase.rpc('remove_push_subscription', { p_endpoint: sub.endpoint }); await sub.unsubscribe(); }
  return 'off';
}
