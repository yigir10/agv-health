import { supabase } from './supabase';

export type CoachRole = 'user' | 'assistant';

export interface CoachMessage {
  id: string;
  user_id: string;
  role: CoachRole;
  content: string;
  created_at: string;
}

export async function loadCoachMessages(): Promise<CoachMessage[]> {
  const { data, error } = await supabase
    .from('coach_messages')
    .select('*')
    .order('created_at', { ascending: true })
    .limit(200);
  if (error) throw new Error(error.message || 'Не удалось загрузить чат.');
  return (data ?? []) as CoachMessage[];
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

export async function askCoach(message: string): Promise<string> {
  const { data, error } = await supabase.functions.invoke<{
    reply?: string;
    error?: string;
  }>('ai-coach', { body: { message } });

  if (error) {
    let msg = error.message || 'Ошибка при обращении к ИИ-коучу.';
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
  if (!reply) throw new Error('ИИ-коуч не вернул ответ. Попробуй ещё раз.');
  return reply;
}
