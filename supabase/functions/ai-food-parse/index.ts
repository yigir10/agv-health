import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

interface RequestBody {
  mode: 'meal' | 'label';
  text?: string;
  imageBase64?: string;
  mimeType?: string;
}

interface ParsedItem {
  name: string;
  grams: number;
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
  confidence: 'high' | 'medium' | 'low';
  note?: string;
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

interface AiSettingsRow {
  provider: string;
  model: string | null;
}

interface AiKeyRow {
  provider: string;
  api_key: string;
}

function buildPrompt(mode: 'meal' | 'label', text?: string): string {
  if (mode === 'label') {
    return [
      'Прочитай таблицу пищевой ценности на фото упаковки продукта.',
      'Верни СТРОГО валидный JSON без markdown и пояснений в формате:',
      '{"items":[{"name":"Название продукта на русском","grams":100,"kcal":0,"protein":0,"fat":0,"carbs":0,"confidence":"high","note":""}]}',
      'Все значения КБЖУ указывай СТРОГО на 100 г (или 100 мл).',
      'Если на этикетке указаны только кДж, раздели кДж на 4.184.',
      text ? `Подсказка от пользователя: ${text}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  }

  return [
    'Оцени состав блюда и КБЖУ по описанию и/или фотографии.',
    'Разбей блюдо на отдельные понятные позиции (если их несколько).',
    'Верни СТРОГО валидный JSON без markdown и пояснений в формате:',
    '{"items":[{"name":"Название на русском","grams":150,"kcal":200,"protein":10,"fat":5,"carbs":28,"confidence":"medium","note":"краткая пометка"}]}',
    'Значения kcal, protein, fat, carbs указывай ИТОГО для указанного количества grams каждой позиции.',
    'Поле confidence: "high", "medium" или "low". Не забывай масло при жарке/соусы, если они видны или упомянуты.',
    text ? `Описание от пользователя: ${text}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function extractJsonText(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start >= 0 && end > start) {
    return cleaned.slice(start, end + 1);
  }
  return cleaned;
}

function sanitizeItems(raw: unknown): ParsedItem[] {
  const obj = raw as { items?: unknown[] };
  if (!obj || !Array.isArray(obj.items)) return [];

  const toNum = (v: unknown, fallback = 0): number => {
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) return fallback;
    return Math.round(n * 10) / 10;
  };

  return obj.items
    .map((item): ParsedItem | null => {
      if (!item || typeof item !== 'object') return null;
      const it = item as Record<string, unknown>;
      const name = String(it.name ?? '').trim();
      if (!name) return null;
      const conf =
        it.confidence === 'high' || it.confidence === 'medium' || it.confidence === 'low'
          ? it.confidence
          : 'medium';
      return {
        name: name.slice(0, 120),
        grams: Math.max(1, toNum(it.grams, 100)),
        kcal: toNum(it.kcal),
        protein: toNum(it.protein),
        fat: toNum(it.fat),
        carbs: toNum(it.carbs),
        confidence: conf,
        note: it.note ? String(it.note).slice(0, 160) : undefined,
      };
    })
    .filter((x): x is ParsedItem => x !== null);
}

async function callGemini(
  apiKey: string,
  model: string,
  prompt: string,
  imageBase64?: string,
  mimeType?: string,
): Promise<string> {
  const parts: Array<Record<string, unknown>> = [{ text: prompt }];
  if (imageBase64 && mimeType) {
    parts.push({ inline_data: { mime_type: mimeType, data: imageBase64 } });
  }
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts }],
      generationConfig: { responseMimeType: 'application/json' },
    }),
  });
  if (!res.ok) {
    throw new Error(`Gemini error (${res.status}): ${await res.text()}`);
  }
  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  return data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
}

async function callOpenAI(
  apiKey: string,
  model: string,
  prompt: string,
  imageBase64?: string,
  mimeType?: string,
): Promise<string> {
  const content: Array<Record<string, unknown>> = [{ type: 'text', text: prompt }];
  if (imageBase64 && mimeType) {
    content.push({
      type: 'image_url',
      image_url: { url: `data:${mimeType};base64,${imageBase64}` },
    });
  }
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: [{ role: 'user', content }],
      response_format: { type: 'json_object' },
    }),
  });
  if (!res.ok) {
    throw new Error(`OpenAI error (${res.status}): ${await res.text()}`);
  }
  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return data.choices?.[0]?.message?.content ?? '';
}

async function callAnthropic(
  apiKey: string,
  model: string,
  prompt: string,
  imageBase64?: string,
  mimeType?: string,
): Promise<string> {
  const content: Array<Record<string, unknown>> = [];
  if (imageBase64 && mimeType) {
    content.push({
      type: 'image',
      source: { type: 'base64', media_type: mimeType, data: imageBase64 },
    });
  }
  content.push({ type: 'text', text: prompt });

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model,
      max_tokens: 1024,
      messages: [{ role: 'user', content }],
    }),
  });
  if (!res.ok) {
    throw new Error(`Anthropic error (${res.status}): ${await res.text()}`);
  }
  const data = (await res.json()) as {
    content?: Array<{ type?: string; text?: string }>;
  };
  return data.content?.find((c) => c.type === 'text')?.text ?? '';
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return new Response(JSON.stringify({ error: 'Требуется авторизация.' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const jwt = authHeader.replace(/^Bearer\s+/i, '');
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const pubKey = req.headers.get('apikey') || getPublishableKey();
    const userClient = createClient(supabaseUrl, pubKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: userData, error: userErr } = await userClient.auth.getUser(jwt);
    if (userErr || !userData.user) {
      return new Response(JSON.stringify({ error: 'Сессия недействительна.' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    let provider = (Deno.env.get('AI_PROVIDER') ?? 'gemini').toLowerCase();
    let apiKey = Deno.env.get('AI_API_KEY') ?? '';
    let customModel = Deno.env.get('AI_MODEL') ?? '';

    const serviceKey = getServiceKey();
    if (serviceKey) {
      const adminClient = createClient(supabaseUrl, serviceKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
      const { data: savedSettings, error: settingsErr } = await adminClient
        .from('ai_settings')
        .select('provider, model')
        .eq('user_id', userData.user.id)
        .maybeSingle();

      if (settingsErr) {
        throw new Error(`Не удалось прочитать настройки ИИ: ${settingsErr.message}`);
      }
      if (savedSettings) {
        const row = savedSettings as AiSettingsRow;
        provider = (row.provider || 'gemini').toLowerCase();
        if (row.model) customModel = row.model;
      }

      const { data: savedKey, error: keyErr } = await adminClient
        .from('ai_keys')
        .select('provider, api_key')
        .eq('user_id', userData.user.id)
        .eq('provider', provider)
        .maybeSingle();

      if (keyErr) {
        throw new Error(`Не удалось прочитать ключ ИИ: ${keyErr.message}`);
      }
      if (savedKey) {
        apiKey = (savedKey as AiKeyRow).api_key;
      }
    }

    if (!apiKey) {
      return new Response(
        JSON.stringify({
          error: `Ключ ИИ для сервиса «${provider}» не сохранён. Открой «Настройки» → «ИИ-распознавание еды» и сохрани ключ.`,
        }),
        {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        },
      );
    }

    const body = (await req.json()) as RequestBody;
    if (!body.text?.trim() && !body.imageBase64) {
      return new Response(
        JSON.stringify({ error: 'Добавь текст описания или фотографию.' }),
        {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        },
      );
    }

    const mode: 'meal' | 'label' = body.mode === 'label' ? 'label' : 'meal';
    const prompt = buildPrompt(mode, body.text?.trim());

    let rawText = '';
    if (provider === 'openai') {
      rawText = await callOpenAI(
        apiKey,
        customModel || 'gpt-6-luna',
        prompt,
        body.imageBase64,
        body.mimeType || 'image/jpeg',
      );
    } else if (provider === 'anthropic') {
      rawText = await callAnthropic(
        apiKey,
        customModel || 'claude-haiku-5-5',
        prompt,
        body.imageBase64,
        body.mimeType || 'image/jpeg',
      );
    } else {
      rawText = await callGemini(
        apiKey,
        customModel || 'gemini-3.5-flash-lite',
        prompt,
        body.imageBase64,
        body.mimeType || 'image/jpeg',
      );
    }

    const parsedJson = JSON.parse(extractJsonText(rawText));
    const items = sanitizeItems(parsedJson);
    if (items.length === 0) {
      return new Response(
        JSON.stringify({ error: 'ИИ не смог распознать продукты. Попробуй уточнить описание.' }),
        {
          status: 422,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        },
      );
    }

    return new Response(JSON.stringify({ items }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Внутренняя ошибка ИИ-сервиса';
    console.error('ai-food-parse error:', message, err);
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
