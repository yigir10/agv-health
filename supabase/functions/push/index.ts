import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

type Db = ReturnType<typeof createClient>;

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

interface PushConfigRow {
  id: number;
  vapid_public_key: string | null;
  vapid_private_key: string | null;
  cron_secret: string | null;
}

interface PushSubscriptionRow {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

interface ReminderProfileRow {
  user_id: string;
  reminder_workout_time: string | null;
  reminder_weigh_time: string | null;
  reminder_water_time: string | null;
  water_goal_ml: number | null;
  timezone: string | null;
  reminder_workout_last_sent: string | null;
  reminder_weigh_last_sent: string | null;
  reminder_water_last_sent: string | null;
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function getPublishableKey(): string {
  const rawNew = Deno.env.get('SUPABASE_PUBLISHABLE_KEYS');
  if (rawNew) {
    try {
      const parsed = JSON.parse(rawNew) as Record<string, string>;
      if (parsed.default) return parsed.default;
    } catch {
      // fallback below
    }
  }
  return Deno.env.get('SUPABASE_ANON_KEY') ?? '';
}

function getServiceKey(): string {
  const rawNew = Deno.env.get('SUPABASE_SECRET_KEYS');
  if (rawNew) {
    try {
      const parsed = JSON.parse(rawNew) as Record<string, string>;
      if (parsed.default) return parsed.default;
    } catch {
      // fallback below
    }
  }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
}

function randomSecret(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function parseTimeMinutes(value: string | null | undefined): number | null {
  if (!value) return null;
  const m = /^(\d{1,2}):(\d{2})/.exec(String(value).trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

function matchWindow(
  scheduled: number,
  actual: number,
  todayDate: string,
  todayWeekday: number,
): { matched: boolean; targetDate: string; targetWeekday: number } {
  const diff = actual - scheduled;
  if (diff >= 0 && diff < 20) {
    return { matched: true, targetDate: todayDate, targetWeekday: todayWeekday };
  }
  // Переход через полночь: например, напоминание на 23:55, а проверка пришла в 00:05
  const wrapDiff = actual + 1440 - scheduled;
  if (wrapDiff >= 0 && wrapDiff < 20) {
    const [y, m, d] = todayDate.split('-').map(Number);
    const prev = new Date(Date.UTC(y, m - 1, d - 1));
    const jsDay = prev.getUTCDay();
    return {
      matched: true,
      targetDate: prev.toISOString().slice(0, 10),
      targetWeekday: jsDay === 0 ? 7 : jsDay,
    };
  }
  return { matched: false, targetDate: todayDate, targetWeekday: todayWeekday };
}

interface LocalNow {
  date: string;
  minutes: number;
  weekday: number;
}

function localNowInZone(now: Date, timeZone: string): LocalNow {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const parts = fmt.formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const y = Number(get('year'));
  const mo = Number(get('month'));
  const d = Number(get('day'));
  const h = Number(get('hour'));
  const mi = Number(get('minute'));
  const jsDay = new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
  return {
    date: `${String(y).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
    minutes: h * 60 + mi,
    weekday: jsDay === 0 ? 7 : jsDay,
  };
}

function getLocalNow(now: Date, timeZone: string | null): LocalNow {
  const zone = (timeZone || '').trim();
  if (zone) {
    try {
      return localNowInZone(now, zone);
    } catch {
      // некорректная зона — считаем по UTC
    }
  }
  return localNowInZone(now, 'UTC');
}

async function getOrCreateConfig(admin: Db): Promise<PushConfigRow> {
  const { data: existing, error } = await admin
    .from('push_config')
    .select('*')
    .eq('id', 1)
    .maybeSingle();
  if (error) throw new Error(`Не удалось прочитать push_config: ${error.message}`);
  const row = existing as PushConfigRow | null;
  if (row && row.vapid_public_key && row.vapid_private_key && row.cron_secret) {
    return row;
  }

  const keys = webpush.generateVAPIDKeys();
  const hasBothKeys = Boolean(row?.vapid_public_key && row?.vapid_private_key);
  const next = {
    id: 1,
    vapid_public_key: hasBothKeys && row ? row.vapid_public_key : keys.publicKey,
    vapid_private_key: hasBothKeys && row ? row.vapid_private_key : keys.privateKey,
    cron_secret: row?.cron_secret || randomSecret(),
    updated_at: new Date().toISOString(),
  };
  const { data: saved, error: saveErr } = await admin
    .from('push_config')
    .upsert(next, { onConflict: 'id' })
    .select('*')
    .single();
  if (saveErr || !saved) {
    throw new Error(`Не удалось сохранить push_config: ${saveErr?.message ?? 'нет данных'}`);
  }
  return saved as PushConfigRow;
}

interface ReminderMessage {
  kind: 'workout' | 'weigh' | 'water';
  title: string;
  body: string;
  tag: string;
}

async function handleSend(req: Request, admin: Db): Promise<Response> {
  const { data: config, error: cfgErr } = await admin
    .from('push_config')
    .select('*')
    .eq('id', 1)
    .maybeSingle();
  if (cfgErr) throw new Error(`Не удалось прочитать push_config: ${cfgErr.message}`);
  const cfg = config as PushConfigRow | null;

  const provided = (req.headers.get('x-cron-secret') || '').trim();
  if (!cfg || !cfg.cron_secret) {
    return json({ error: 'Push не настроен: нет записи push_config.' }, 400);
  }
  if (!provided || provided !== cfg.cron_secret) {
    return json({ error: 'Неверный или отсутствующий x-cron-secret.' }, 401);
  }
  if (!cfg.vapid_public_key || !cfg.vapid_private_key) {
    return json({ error: 'VAPID-ключи не созданы.' }, 400);
  }

  const { data: profilesData, error: profErr } = await admin
    .from('profiles')
    .select(
      'user_id, reminder_workout_time, reminder_weigh_time, reminder_water_time, water_goal_ml, timezone, reminder_workout_last_sent, reminder_weigh_last_sent, reminder_water_last_sent',
    );
  if (profErr) throw new Error(`Не удалось прочитать профили: ${profErr.message}`);

  const { data: subsData, error: subsErr } = await admin
    .from('push_subscriptions')
    .select('id, user_id, endpoint, p256dh, auth');
  if (subsErr) throw new Error(`Не удалось прочитать подписки: ${subsErr.message}`);

  const subsByUser = new Map<string, PushSubscriptionRow[]>();
  for (const s of (subsData ?? []) as PushSubscriptionRow[]) {
    const list = subsByUser.get(s.user_id) ?? [];
    list.push({ ...s });
    subsByUser.set(s.user_id, list);
  }

  const now = new Date();
  let totalSent = 0;
  let removed = 0;
  const subject = Deno.env.get('VAPID_SUBJECT') || 'https://agv-health.vercel.app';

  for (const profile of (profilesData ?? []) as ReminderProfileRow[]) {
    const userSubs = subsByUser.get(profile.user_id);
    if (!userSubs || userSubs.length === 0) continue;

    const local = getLocalNow(now, profile.timezone);
    const reminders: ReminderMessage[] = [];

    const workoutMinutes = parseTimeMinutes(profile.reminder_workout_time);
    const workoutWin =
      workoutMinutes != null
        ? matchWindow(workoutMinutes, local.minutes, local.date, local.weekday)
        : null;
    if (
      workoutWin?.matched &&
      profile.reminder_workout_last_sent !== workoutWin.targetDate
    ) {
      const { data: sched, error: schedErr } = await admin
        .from('workout_schedule')
        .select('template_id')
        .eq('user_id', profile.user_id)
        .eq('weekday', workoutWin.targetWeekday)
        .maybeSingle();
      if (schedErr) {
        console.error('push schedule error:', schedErr.message);
      } else if (sched?.template_id) {
        let templateName = '';
        const { data: tpl, error: tplErr } = await admin
          .from('workout_templates')
          .select('name')
          .eq('id', sched.template_id)
          .maybeSingle();
        if (tplErr) console.error('push template error:', tplErr.message);
        else templateName = (tpl?.name as string | undefined)?.trim() ?? '';
        reminders.push({
          kind: 'workout',
          title: 'Пора на тренировку',
          body: templateName
            ? `Сегодня по плану: ${templateName}`
            : 'Сегодня тренировка по расписанию',
          tag: 'agv-workout',
        });
      }
    }

    const weighMinutes = parseTimeMinutes(profile.reminder_weigh_time);
    const weighWin =
      weighMinutes != null
        ? matchWindow(weighMinutes, local.minutes, local.date, local.weekday)
        : null;
    if (
      weighWin?.matched &&
      profile.reminder_weigh_last_sent !== weighWin.targetDate
    ) {
      const { data: weightRow, error: weightErr } = await admin
        .from('weight_logs')
        .select('id')
        .eq('user_id', profile.user_id)
        .eq('log_date', weighWin.targetDate)
        .maybeSingle();
      if (weightErr) {
        console.error('push weight check error:', weightErr.message);
      } else if (!weightRow) {
        reminders.push({
          kind: 'weigh',
          title: 'Пора взвеситься',
          body: 'Запиши вес за сегодня в AGV HEALTH',
          tag: 'agv-weigh',
        });
      }
    }

    const waterMinutes = parseTimeMinutes(profile.reminder_water_time);
    const waterWin =
      waterMinutes != null
        ? matchWindow(waterMinutes, local.minutes, local.date, local.weekday)
        : null;
    if (
      waterWin?.matched &&
      profile.reminder_water_last_sent !== waterWin.targetDate
    ) {
      const goalMl = Math.max(0, Number(profile.water_goal_ml ?? 2000));
      const { data: waterRows, error: waterErr } = await admin
        .from('water_logs')
        .select('amount_ml')
        .eq('user_id', profile.user_id)
        .eq('log_date', waterWin.targetDate);
      if (waterErr) {
        console.error('push water check error:', waterErr.message);
      } else {
        const drunkMl = (waterRows ?? []).reduce(
          (s: number, r: { amount_ml?: number }) => s + Number(r.amount_ml ?? 0),
          0,
        );
        if (goalMl === 0 || drunkMl < goalMl) {
          reminders.push({
            kind: 'water',
            title: 'Пора выпить воды',
            body: goalMl > 0 ? `Сегодня выпито ${drunkMl} из ${goalMl} мл` : 'Не забудь выпить стакан воды',
            tag: 'agv-water',
          });
        }
      }
    }

    for (const rem of reminders) {
      const payload = JSON.stringify({
        title: rem.title,
        body: rem.body,
        tag: rem.tag,
        url: '/',
      });
      let delivered = 0;

      for (const sub of [...userSubs]) {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.p256dh, auth: sub.auth },
            },
            payload,
            {
              TTL: 3600,
              vapidDetails: {
                subject,
                publicKey: cfg.vapid_public_key,
                privateKey: cfg.vapid_private_key,
              },
            },
          );
          delivered += 1;
        } catch (err) {
          const statusCode = (err as { statusCode?: number })?.statusCode;
          if (statusCode === 404 || statusCode === 410) {
            const { error: delErr } = await admin
              .from('push_subscriptions')
              .delete()
              .eq('id', sub.id);
            if (!delErr) {
              const idx = userSubs.indexOf(sub);
              if (idx >= 0) userSubs.splice(idx, 1);
              removed += 1;
            }
          } else {
            console.error(
              'push send error:',
              statusCode ?? 'нет кода',
              err instanceof Error ? err.message : String(err),
            );
          }
        }
      }

      if (delivered > 0) {
        totalSent += delivered;
        const column =
          rem.kind === 'workout'
            ? 'reminder_workout_last_sent'
            : rem.kind === 'water'
              ? 'reminder_water_last_sent'
              : 'reminder_weigh_last_sent';
        const sentDate =
          rem.kind === 'workout'
            ? (workoutWin?.targetDate ?? local.date)
            : rem.kind === 'water'
              ? (waterWin?.targetDate ?? local.date)
              : (weighWin?.targetDate ?? local.date);
        const { error: updErr } = await admin
          .from('profiles')
          .update({ [column]: sentDate })
          .eq('user_id', profile.user_id);
        if (updErr) console.error('push last_sent update error:', updErr.message);
      }
    }
  }

  return json({ ok: true, checked: (profilesData ?? []).length, sent: totalSent, removed });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return json({ error: 'Метод не поддерживается.' }, 405);
  }

  try {
    const body = (await req.json().catch(() => ({}))) as {
      action?: string;
      subscription?: { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
      endpoint?: string;
    };
    const action = (body.action || '').trim();

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceKey = getServiceKey();
    if (!serviceKey) {
      throw new Error('Сервер не настроен: нет служебного ключа Supabase.');
    }
    const admin = createClient(supabaseUrl, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    if (action === 'send') {
      return await handleSend(req, admin);
    }

    if (action === 'subscribe' || action === 'unsubscribe' || action === 'key' || action === 'test') {
      const authHeader = req.headers.get('Authorization');
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return json({ error: 'Требуется авторизация.' }, 401);
      }
      const jwt = authHeader.replace(/^Bearer\s+/i, '');
      const pubKey = req.headers.get('apikey') || getPublishableKey();
      const userClient = createClient(supabaseUrl, pubKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
      const { data: userData, error: userErr } = await userClient.auth.getUser(jwt);
      if (userErr || !userData.user) {
        return json({ error: 'Сессия недействительна.' }, 401);
      }
      const userId = userData.user.id;

      if (action === 'key') {
        const cfg = await getOrCreateConfig(admin);
        return json({ publicKey: cfg.vapid_public_key ?? '' });
      }

      if (action === 'test') {
        const cfg = await getOrCreateConfig(admin);
        if (!cfg.vapid_public_key || !cfg.vapid_private_key) {
          return json({ error: 'VAPID-ключи не созданы.' }, 400);
        }
        const { data: userSubs, error: subErr } = await admin
          .from('push_subscriptions')
          .select('id, endpoint, p256dh, auth')
          .eq('user_id', userId);
        if (subErr) throw new Error(`Не удалось прочитать подписки: ${subErr.message}`);
        if (!userSubs || userSubs.length === 0) {
          return json({ error: 'Сначала включи напоминания на этом устройстве.' }, 400);
        }
        const subject = Deno.env.get('VAPID_SUBJECT') || 'https://agv-health.vercel.app';
        const payload = JSON.stringify({
          title: 'AGV HEALTH',
          body: 'Тестовое напоминание — уведомления работают!',
          tag: 'agv-test',
          url: '/',
        });
        let sent = 0;
        for (const sub of userSubs as Array<Omit<PushSubscriptionRow, 'user_id'>>) {
          try {
            await webpush.sendNotification(
              { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
              payload,
              {
                TTL: 300,
                vapidDetails: {
                  subject,
                  publicKey: cfg.vapid_public_key,
                  privateKey: cfg.vapid_private_key,
                },
              },
            );
            sent += 1;
          } catch (err) {
            const statusCode = (err as { statusCode?: number })?.statusCode;
            if (statusCode === 404 || statusCode === 410) {
              await admin.from('push_subscriptions').delete().eq('id', sub.id);
            } else {
              console.error('push test send error:', statusCode ?? 'нет кода', err);
            }
          }
        }
        if (sent === 0) {
          return json({ error: 'Не удалось доставить тестовое уведомление. Выключи и включи напоминания заново.' }, 502);
        }
        return json({ ok: true, sent });
      }

      if (action === 'subscribe') {
        const sub = body.subscription;
        const endpoint = (sub?.endpoint ?? '').trim();
        const p256dh = (sub?.keys?.p256dh ?? '').trim();
        const auth = (sub?.keys?.auth ?? '').trim();
        if (!endpoint || !p256dh || !auth) {
          return json({ error: 'Некорректная подписка на уведомления.' }, 400);
        }
        try {
          new URL(endpoint);
        } catch {
          return json({ error: 'Некорректный адрес подписки.' }, 400);
        }
        const { error } = await admin.from('push_subscriptions').upsert(
          {
            user_id: userId,
            endpoint,
            p256dh,
            auth,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'endpoint' },
        );
        if (error) throw new Error(`Не удалось сохранить подписку: ${error.message}`);
        return json({ ok: true });
      }

      const endpoint = (body.endpoint ?? '').trim();
      if (!endpoint) {
        return json({ error: 'Не указан адрес подписки.' }, 400);
      }
      const { error } = await admin
        .from('push_subscriptions')
        .delete()
        .eq('user_id', userId)
        .eq('endpoint', endpoint);
      if (error) throw new Error(`Не удалось удалить подписку: ${error.message}`);
      return json({ ok: true });
    }

    return json({ error: 'Неизвестное действие.' }, 400);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Неизвестная ошибка';
    console.error('push function error:', message);
    return json({ error: 'Внутренняя ошибка сервера. Попробуй ещё раз позже.' }, 500);
  }
});
