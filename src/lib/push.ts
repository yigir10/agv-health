// Web Push-напоминания: подписка на устройстве и отписка.
// VAPID-ключи и отправка живут в Edge Function `push`.

import { supabase } from './supabase';

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? '';
const supabaseKey = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) ?? '';

export function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function notificationPermission(): NotificationPermission | 'unsupported' {
  if (!isPushSupported()) return 'unsupported';
  return Notification.permission;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

async function callPushApi<T>(
  body: Record<string, unknown>,
  token?: string,
): Promise<T> {
  const res = await fetch(`${supabaseUrl}/functions/v1/push`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: supabaseKey,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data?.error || `Сервис напоминаний недоступен (код ${res.status}).`);
  }
  return data;
}

async function getAccessToken(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Требуется авторизация.');
  return token;
}

async function fetchVapidPublicKey(token: string): Promise<string> {
  const data = await callPushApi<{ publicKey?: string }>({ action: 'key' }, token);
  const key = (data.publicKey ?? '').trim();
  if (!key) {
    throw new Error('Сервер напоминаний не настроен: нет ключа push.');
  }
  return key;
}

export async function hasPushSubscription(): Promise<boolean> {
  if (!isPushSupported()) return false;
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    return Boolean(sub);
  } catch {
    return false;
  }
}

export async function enablePush(): Promise<void> {
  if (!isPushSupported()) {
    throw new Error(
      'Push-уведомления поддерживаются только в установленном приложении (на iPhone — iOS 16.4+).',
    );
  }
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error('Уведомления запрещены. Разреши их в настройках телефона или браузера.');
  }

  const token = await getAccessToken();
  const publicKey = await fetchVapidPublicKey(token);
  const reg = await navigator.serviceWorker.ready;

  let subscription = await reg.pushManager.getSubscription();
  if (!subscription) {
    subscription = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    });
  }

  try {
    await callPushApi(
      { action: 'subscribe', subscription: subscription.toJSON() },
      token,
    );
  } catch (err) {
    try {
      await subscription.unsubscribe();
    } catch {
      // ignore
    }
    throw err;
  }
}

export async function disablePush(): Promise<void> {
  if (!isPushSupported()) return;
  const reg = await navigator.serviceWorker.ready;
  const subscription = await reg.pushManager.getSubscription();
  if (!subscription) return;

  try {
    const token = await getAccessToken();
    await callPushApi({ action: 'unsubscribe', endpoint: subscription.endpoint }, token);
  } catch {
    // даже если сервер недоступен — отписываемся на устройстве
  }
  await subscription.unsubscribe();
}

export async function sendTestPush(): Promise<void> {
  const token = await getAccessToken();
  await callPushApi({ action: 'test' }, token);
}

export function currentTimezone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
}
