// Кэш последних данных для просмотра без сети (localStorage, отдельно по пользователю).

const PREFIX = 'agv_cache_v1_';

interface CacheEnvelope<T> {
  t: number;
  data: T;
}

function storageKey(userId: string, name: string): string {
  return `${PREFIX}${userId}_${name}`;
}

export function saveCache<T>(userId: string, name: string, data: T): void {
  try {
    const envelope: CacheEnvelope<T> = { t: Date.now(), data };
    localStorage.setItem(storageKey(userId, name), JSON.stringify(envelope));
  } catch {
    // нет места или приватный режим — просто не кэшируем
  }
}

export function readCache<T>(userId: string, name: string): T | null {
  try {
    const raw = localStorage.getItem(storageKey(userId, name));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEnvelope<T> | null;
    if (!parsed || typeof parsed !== 'object' || !('data' in parsed)) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

export function removeCache(userId: string, name: string): void {
  try {
    localStorage.removeItem(storageKey(userId, name));
  } catch {
    // ignore
  }
}

/** Удаляет весь локальный кэш данных пользователя. */
export function clearUserCache(userId: string): void {
  try {
    const prefix = `${PREFIX}${userId}_`;
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key && key.startsWith(prefix)) keys.push(key);
    }
    keys.forEach((key) => localStorage.removeItem(key));
  } catch {
    // ignore
  }
}

export interface CachedResult<T> {
  data: T | null;
  fromCache: boolean;
}

/**
 * Запрос к Supabase с сохранением результата в кэш.
 * Без сети или при ошибке возвращает последние сохранённые данные.
 */
export async function cachedFetch<T>(
  userId: string,
  name: string,
  run: () => PromiseLike<{ data: T | null; error: unknown }>,
  options?: { cacheNull?: boolean },
): Promise<CachedResult<T>> {
  const fromCache = (): CachedResult<T> => {
    const cached = readCache<T>(userId, name);
    return { data: cached, fromCache: cached !== null };
  };
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return fromCache();
  }
  try {
    const { data, error } = await run();
    if (error) return fromCache();
    if (data !== null && data !== undefined) {
      saveCache(userId, name, data);
    } else if (options?.cacheNull) {
      saveCache(userId, name, null as T);
    }
    return { data: data ?? null, fromCache: false };
  } catch {
    return fromCache();
  }
}
