import { cachedFetch, saveCache } from './offlineCache';
import { supabase } from './supabase';

export type CoachRole = 'user' | 'assistant';

export interface CoachMessage {
  id: string;
  user_id: string;
  role: CoachRole;
  content: string;
  created_at: string;
  tokens?: number;
}

export interface CoachMemory {
  id: string;
  user_id: string;
  content: string;
  created_at: string;
}

export async function loadCoachMessages(): Promise<CoachMessage[]> {
  const { data: userData } = await supabase.auth.getUser();
  const uid = userData.user?.id;
  if (!uid) throw new Error('Требуется авторизация.');
  const res = await cachedFetch<CoachMessage[]>(uid, 'coach_messages', () =>
    supabase
      .from('coach_messages')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(200),
  );
  if (res.data === null) throw new Error('Не удалось загрузить чат.');
  return [...res.data].reverse();
}

export async function clearCoachMessages(): Promise<void> {
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) throw new Error('Требуется авторизация.');
  const { error } = await supabase
    .from('coach_messages')
    .delete()
    .eq('user_id', userData.user.id);
  if (error) throw new Error(error.message || 'Не удалось очистить чат.');
  saveCache(userData.user.id, 'coach_messages', []);
}

export async function loadMemories(): Promise<CoachMemory[]> {
  const { data: userData } = await supabase.auth.getUser();
  const uid = userData.user?.id;
  if (!uid) throw new Error('Требуется авторизация.');
  const res = await cachedFetch<CoachMemory[]>(uid, 'coach_memories', () =>
    supabase
      .from('coach_memories')
      .select('*')
      .eq('user_id', uid)
      .order('created_at', { ascending: true })
      .limit(50),
  );
  if (res.data === null) throw new Error('Не удалось загрузить память.');
  return res.data;
}

export async function addMemory(content: string): Promise<void> {
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) throw new Error('Требуется авторизация.');
  const item = content.trim().slice(0, 300);
  if (!item) throw new Error('Введи факт для памяти.');

  const { count, error: countError } = await supabase
    .from('coach_memories')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userData.user.id);
  if (countError) throw new Error(countError.message || 'Не удалось проверить память.');
  if ((count ?? 0) >= 50) throw new Error('В памяти уже 50 фактов — удали лишние, чтобы добавить новый.');

  const { error } = await supabase.from('coach_memories').insert({
    user_id: userData.user.id,
    content: item,
  });
  if (error) throw new Error(error.message || 'Не удалось добавить факт.');
}

export async function deleteMemory(id: string): Promise<void> {
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) throw new Error('Требуется авторизация.');
  const { error } = await supabase
    .from('coach_memories')
    .delete()
    .eq('id', id)
    .eq('user_id', userData.user.id);
  if (error) throw new Error(error.message || 'Не удалось удалить факт.');
}

const COACH_TIMEOUT_MS = 90_000;

export async function askCoach(
  message: string,
  onDelta?: (chunk: string) => void,
): Promise<string> {
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token;
  if (!token) throw new Error('Требуется авторизация.');

  const baseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? '';
  const pubKey = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) ?? '';
  const controller = new AbortController();
  let timedOut = false;
  const timer = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, COACH_TIMEOUT_MS);

  const timeoutError = () =>
    new Error('Коч думает слишком долго. Проверь интернет и попробуй ещё раз.');

  try {
    let res: Response;
    try {
      res = await fetch(`${baseUrl}/functions/v1/ai-coach`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          apikey: pubKey,
        },
        body: JSON.stringify({ message, stream: true }),
        signal: controller.signal,
      });
    } catch {
      if (timedOut) throw timeoutError();
      throw new Error('Не удалось связаться с кочем. Проверь интернет и попробуй ещё раз.');
    }

    if (!res.ok) {
      let msg = `Ошибка при обращении к ИИ-кочу (код ${res.status}).`;
      try {
        const body = (await res.json()) as { error?: string; message?: string };
        if (body?.error) msg = body.error;
        else if (body?.message) msg = body.message;
      } catch {
        try {
          const text = (await res.text()).trim();
          if (text) msg = text.slice(0, 300);
        } catch {
          // оставляем исходный текст ошибки
        }
      }
      throw new Error(msg);
    }

    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.includes('text/event-stream') || !res.body) {
      const data = (await res.json()) as { reply?: string; error?: string };
      if (data.error) throw new Error(data.error);
      const reply = data.reply?.trim();
      if (!reply) throw new Error('ИИ-коч не вернул ответ. Попробуй ещё раз.');
      onDelta?.(reply);
      return reply;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let full = '';
    let streamError: string | null = null;

    const handleEvent = (raw: string) => {
      for (const line of raw.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const payload = trimmed.slice(5).trim();
        if (!payload) continue;
        try {
          const evt = JSON.parse(payload) as {
            type?: string;
            text?: string;
            reply?: string;
            error?: string;
          };
          if (evt.type === 'delta' && typeof evt.text === 'string') {
            full += evt.text;
            onDelta?.(evt.text);
          } else if (evt.type === 'done' && typeof evt.reply === 'string') {
            full = evt.reply;
          } else if (evt.type === 'error' && evt.error) {
            streamError = evt.error;
          }
        } catch {
          // пропускаем некорректный фрагмент потока
        }
      }
    };

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let sep = buffer.indexOf('\n\n');
        while (sep !== -1) {
          const rawEvent = buffer.slice(0, sep);
          buffer = buffer.slice(sep + 2);
          handleEvent(rawEvent);
          sep = buffer.indexOf('\n\n');
        }
      }
      if (buffer.trim()) handleEvent(buffer);
    } catch {
      if (timedOut) throw timeoutError();
      throw new Error('Связь с кочем прервалась. Попробуй ещё раз.');
    }

    if (streamError) throw new Error(streamError);
    const reply = full.trim();
    if (!reply) throw new Error('ИИ-коч не вернул ответ. Попробуй ещё раз.');
    return reply;
  } finally {
    window.clearTimeout(timer);
  }
}