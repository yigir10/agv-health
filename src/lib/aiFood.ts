import type { AiFoodParsedItem } from '../types/database';
import { supabase } from './supabase';

export async function fileToCompressedBase64(
  file: File,
  maxSide = 1280,
): Promise<{ base64: string; mimeType: string }> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Не удалось прочитать изображение.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Не удалось обработать фотографию.'));
    el.src = dataUrl;
  });

  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Не удалось сжать фотографию.');
  ctx.drawImage(img, 0, 0, width, height);

  const compressedUrl = canvas.toDataURL('image/jpeg', 0.82);
  const commaIdx = compressedUrl.indexOf(',');
  return {
    base64: compressedUrl.slice(commaIdx + 1),
    mimeType: 'image/jpeg',
  };
}

export interface ParseFoodParams {
  mode: 'meal' | 'label';
  text?: string;
  imageBase64?: string;
  mimeType?: string;
}

export type AiProvider = 'gemini' | 'openai' | 'anthropic';

export interface AiSettingsStatus {
  provider: AiProvider;
  model: string | null;
  has_key: boolean;
  saved_providers: AiProvider[];
}

export async function loadAiSettingsStatus(): Promise<AiSettingsStatus | null> {
  const { data, error } = await supabase.rpc('get_ai_settings_status');
  if (error) throw new Error(error.message || 'Не удалось загрузить настройки ИИ.');
  const rows = (data ?? []) as AiSettingsStatus[];
  return rows[0] ?? null;
}

export async function saveAiSettings(params: { provider: AiProvider; model: string }): Promise<void> {
  const { error } = await supabase.rpc('save_ai_settings', {
    p_provider: params.provider,
    p_model: params.model.trim(),
  });
  if (error) throw new Error(error.message || 'Не удалось сохранить настройки ИИ.');
}

export async function saveAiKey(params: { provider: AiProvider; apiKey: string }): Promise<void> {
  const { error } = await supabase.rpc('save_ai_key', {
    p_provider: params.provider,
    p_api_key: params.apiKey.trim(),
  });
  if (error) throw new Error(error.message || 'Не удалось сохранить ключ ИИ.');
}

export async function parseFoodWithAI(params: ParseFoodParams): Promise<AiFoodParsedItem[]> {
  const { data, error } = await supabase.functions.invoke<{
    items?: AiFoodParsedItem[];
    error?: string;
  }>('ai-food-parse', { body: params });

  if (error) {
    let message = error.message || 'Ошибка при обращении к ИИ-сервису.';
    try {
      const ctx = (error as unknown as { context?: Response }).context;
      if (ctx && typeof ctx.json === 'function') {
        const body = (await ctx.json()) as { error?: string; message?: string };
        if (body?.error) message = body.error;
        else if (body?.message) message = body.message;
      }
    } catch {
      // оставляем исходный текст ошибки
    }
    throw new Error(message);
  }
  if (data?.error) {
    throw new Error(data.error);
  }
  if (!data?.items || data.items.length === 0) {
    throw new Error('ИИ не вернул распознанные позиции.');
  }
  return data.items;
}

export async function deleteAiKey(provider: AiProvider): Promise<void> {
  const { error } = await supabase.rpc('delete_ai_key', { p_provider: provider });
  if (error) throw new Error(error.message || 'Не удалось удалить ключ ИИ.');
}

export async function checkAiKey(provider: AiProvider): Promise<void> {
  const { data, error } = await supabase.functions.invoke<{
    ok?: boolean;
    error?: string;
  }>('ai-food-parse', { body: { mode: 'check', provider } });

  if (error) {
    let message = error.message || 'Не удалось проверить ключ ИИ.';
    try {
      const ctx = (error as unknown as { context?: Response }).context;
      if (ctx && typeof ctx.json === 'function') {
        const body = (await ctx.json()) as { error?: string; message?: string };
        if (body?.error) message = body.error;
        else if (body?.message) message = body.message;
      }
    } catch {
      // оставляем исходный текст ошибки
    }
    throw new Error(message);
  }
  if (data?.error) throw new Error(data.error);
  if (!data?.ok) throw new Error('Ключ ИИ не прошёл проверку.');
}
