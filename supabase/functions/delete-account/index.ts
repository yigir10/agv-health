import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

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

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return json({ error: 'Метод не поддерживается.' }, 405);
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return json({ error: 'Требуется авторизация.' }, 401);
    }

    const jwt = authHeader.replace(/^Bearer\s+/i, '');
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const pubKey = req.headers.get('apikey') || getPublishableKey();
    const userClient = createClient(supabaseUrl, pubKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: userData, error: userErr } = await userClient.auth.getUser(jwt);
    if (userErr || !userData.user) {
      return json({ error: 'Сессия недействительна.' }, 401);
    }

    const serviceKey = getServiceKey();
    if (!serviceKey) {
      throw new Error('Сервер не настроен: нет служебного ключа Supabase.');
    }
    const admin = createClient(supabaseUrl, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { error: delErr } = await admin.auth.admin.deleteUser(userData.user.id);
    if (delErr) {
      console.error('delete-account error:', delErr.message);
      return json({ error: 'Не удалось удалить аккаунт. Попробуй ещё раз позже.' }, 500);
    }

    return json({ ok: true });
  } catch (err) {
    console.error('delete-account error:', err);
    return json({ error: 'Внутренняя ошибка сервера. Попробуй ещё раз позже.' }, 500);
  }
});
