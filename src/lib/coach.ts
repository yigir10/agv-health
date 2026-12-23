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
  const { data, error } = await supabase
    .from('coach_messages')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) throw new Error(error.message || 'Не удалось загрузить чат.');
  return ((data ?? []) as CoachMessage[]).reverse();
}

export async function clearCoachMessages(): Promise<void> {
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) throw new Error('Требуется авторизация.');
  const { error } = await supabase
    .from('coach_messages')
    .delete()
    .eq('user_id', userData.user.id);
  if (error) throw new Error(error.message || 'Не удалось очистить чат.');
}

export async function loadMemories(): Promise<CoachMemory[]> {
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) throw new Error('Требуется авторизация.');
  const { data, error } = await supabase
    .from('coach_memories')
    .select('*')
    .eq('user_id', userData.user.id)
    .order('created_at', { ascending: true })
    .limit(50);
  if (error) throw new Error(error.message || 'Не удалось загрузить память.');
  return (data ?? []) as CoachMemory[];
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

export async function askCoach(message: string): Promise<string> {
  const { data, error } = await supabase.functions.invoke<{
    reply?: string;
    error?: string;
    tokens?: number;
  }>('ai-coach', { body: { message } });

  if (error) {
    let msg = error.message || 'Ошибка при обращении к ИИ-кочу.';
    try {
      const ctx = (error as unknown as { context?: Response }).context;
      if (ctx && typeof ctx.json === 'function') {
        const body = (await ctx.json()) as { error?: string; message?: string };
        if (body?.error) msg = body.error;
        else if (body?.message) msg = body.message;
      }
    } catch {
      // оставляем исходный текст ошибки
    }
    throw new Error(msg);
  }
  if (data?.error) throw new Error(data.error);
  const reply = data?.reply?.trim();
  if (!reply) throw new Error('ИИ-коч не вернул ответ. Попробуй ещё раз.');
  return reply;
}