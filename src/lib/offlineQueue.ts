import type { ActiveWorkoutDraft, FoodLog } from '../types/database';
import { supabase } from './supabase';

const DRAFT_KEY = 'agv_health_active_workout';
const WORKOUT_QUEUE_KEY = 'agv_health_workout_queue';
const WEIGHT_QUEUE_KEY = 'agv_health_weight_queue';
const FOOD_QUEUE_KEY = 'agv_health_food_queue';

export interface QueuedWorkoutSet {
  id: string;
  user_id: string;
  workout_id: string;
  exercise_id: string;
  set_number: number;
  weight: number;
  reps: number;
  completed: boolean;
  created_at?: string;
}

export interface QueuedWorkout {
  id: string;
  user_id: string;
  template_id: string | null;
  name: string;
  started_at: string;
  finished_at: string;
  sets: QueuedWorkoutSet[];
}

export interface QueuedWeight {
  user_id: string;
  log_date: string;
  weight_kg: number;
}

export type QueuedFood = FoodLog;

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage errors
  }
}

export function loadActiveDraft(userId?: string): ActiveWorkoutDraft | null {
  const draft = readJson<ActiveWorkoutDraft | null>(DRAFT_KEY, null);
  if (!draft) return null;
  // Старый черновик без user_id считаем своим (совместимость).
  if (userId && draft.user_id && draft.user_id !== userId) return null;
  return draft;
}

export function saveActiveDraft(draft: ActiveWorkoutDraft): void {
  writeJson(DRAFT_KEY, draft);
}

export function clearActiveDraft(userId?: string): void {
  try {
    if (userId) {
      const existing = readJson<ActiveWorkoutDraft | null>(DRAFT_KEY, null);
      if (existing?.user_id && existing.user_id !== userId) return;
    }
    localStorage.removeItem(DRAFT_KEY);
  } catch {
    // ignore
  }
}

export function enqueueWorkout(workout: QueuedWorkout): void {
  const queue = readJson<QueuedWorkout[]>(WORKOUT_QUEUE_KEY, []);
  const filtered = queue.filter((w) => w.id !== workout.id);
  writeJson(WORKOUT_QUEUE_KEY, [...filtered, workout]);
}

export function getQueuedWorkouts(userId?: string): QueuedWorkout[] {
  const queue = readJson<QueuedWorkout[]>(WORKOUT_QUEUE_KEY, []);
  return userId ? queue.filter((w) => w.user_id === userId) : queue;
}

export function removeQueuedWorkout(userId: string, workoutId: string): void {
  const queue = readJson<QueuedWorkout[]>(WORKOUT_QUEUE_KEY, []);
  writeJson(
    WORKOUT_QUEUE_KEY,
    queue.filter((w) => !(w.user_id === userId && w.id === workoutId)),
  );
}

export function enqueueWeight(entry: QueuedWeight): void {
  const queue = readJson<QueuedWeight[]>(WEIGHT_QUEUE_KEY, []);
  const filtered = queue.filter(
    (w) => !(w.user_id === entry.user_id && w.log_date === entry.log_date),
  );
  writeJson(WEIGHT_QUEUE_KEY, [...filtered, entry]);
}

export function getQueuedWeights(userId: string): QueuedWeight[] {
  return readJson<QueuedWeight[]>(WEIGHT_QUEUE_KEY, []).filter((w) => w.user_id === userId);
}

export function getQueuedWeight(userId: string, logDate: string): QueuedWeight | null {
  return (
    readJson<QueuedWeight[]>(WEIGHT_QUEUE_KEY, []).find(
      (w) => w.user_id === userId && w.log_date === logDate,
    ) ?? null
  );
}

export function removeQueuedWeight(userId: string, logDate: string): void {
  const queue = readJson<QueuedWeight[]>(WEIGHT_QUEUE_KEY, []);
  writeJson(
    WEIGHT_QUEUE_KEY,
    queue.filter((w) => !(w.user_id === userId && w.log_date === logDate)),
  );
}

export function getQueuedFoods(userId?: string, logDate?: string): QueuedFood[] {
  const queue = readJson<QueuedFood[]>(FOOD_QUEUE_KEY, []);
  return queue.filter(
    (f) =>
      (!userId || f.user_id === userId) && (!logDate || f.log_date === logDate),
  );
}

export function enqueueFood(entry: QueuedFood): void {
  const queue = readJson<QueuedFood[]>(FOOD_QUEUE_KEY, []);
  const filtered = queue.filter((f) => f.id !== entry.id);
  writeJson(FOOD_QUEUE_KEY, [...filtered, entry]);
}

export function removeQueuedFood(id: string, userId: string): void {
  const queue = readJson<QueuedFood[]>(FOOD_QUEUE_KEY, []);
  writeJson(
    FOOD_QUEUE_KEY,
    queue.filter((f) => !(f.id === id && f.user_id === userId)),
  );
}

export function updateQueuedFood(
  id: string,
  patch: Partial<QueuedFood>,
  userId: string,
): void {
  const queue = readJson<QueuedFood[]>(FOOD_QUEUE_KEY, []);
  writeJson(
    FOOD_QUEUE_KEY,
    queue.map((f) => (f.id === id && f.user_id === userId ? { ...f, ...patch } : f)),
  );
}

/**
 * Пытается записать еду в БД. При отсутствии сети или сетевой ошибке —
 * кладёт записи в офлайн-очередь (с тем же id, чтобы повтор не задвоил).
 * Ошибку базы (с кодом) возвращает как 'error' и в очередь не кладёт.
 */
export async function insertFoodLogs(
  entries: QueuedFood[],
): Promise<'synced' | 'queued' | 'error'> {
  if (entries.length === 0) return 'synced';
  if (navigator.onLine) {
    try {
      const { error } = await supabase.from('food_logs').insert(entries);
      if (!error) return 'synced';
      if (error.code) {
        console.error('insertFoodLogs: ошибка базы:', error);
        return 'error';
      }
    } catch (err) {
      console.error('insertFoodLogs: сетевая ошибка:', err);
    }
  }
  entries.forEach((entry) => enqueueFood(entry));
  return 'queued';
}

/** Убирает из офлайн-очередей отложенные записи пользователя и его черновик тренировки. */
export function clearUserOfflineData(userId: string): void {
  const workouts = readJson<QueuedWorkout[]>(WORKOUT_QUEUE_KEY, []).filter(
    (w) => w.user_id !== userId,
  );
  const weights = readJson<QueuedWeight[]>(WEIGHT_QUEUE_KEY, []).filter(
    (w) => w.user_id !== userId,
  );
  const foods = readJson<QueuedFood[]>(FOOD_QUEUE_KEY, []).filter((f) => f.user_id !== userId);
  writeJson(WORKOUT_QUEUE_KEY, workouts);
  writeJson(WEIGHT_QUEUE_KEY, weights);
  writeJson(FOOD_QUEUE_KEY, foods);
  clearActiveDraft(userId);
}

export function getQueueCount(userId?: string): number {
  const wq = readJson<QueuedWorkout[]>(WORKOUT_QUEUE_KEY, []);
  const weightq = readJson<QueuedWeight[]>(WEIGHT_QUEUE_KEY, []);
  const foodq = readJson<QueuedFood[]>(FOOD_QUEUE_KEY, []);
  const own = (list: Array<{ user_id: string }>) =>
    userId ? list.filter((x) => x.user_id === userId).length : list.length;
  return own(wq) + own(weightq) + own(foodq);
}

function isPermanentDbError(error: { code?: string; status?: number } | null | undefined): boolean {
  const code = error?.code ?? '';
  if (!code) return false;
  // 22xxx (неверные данные), 23xxx (ограничения/дубли/внешний ключ), 42xxx (синтаксис/права/колонки)
  if (/^(22|23|42)/.test(code)) return true;
  // PostgREST PGRST2xx/PGRST3xx (не считая временных 5xx)
  if (code === 'PGRST204' || code === 'PGRST205') return true;
  return false;
}

function sameFoodSnapshot(a: QueuedFood, b: QueuedFood): boolean {
  return (
    a.log_date === b.log_date &&
    a.meal_type === b.meal_type &&
    a.grams === b.grams &&
    a.kcal === b.kcal &&
    a.protein === b.protein &&
    a.fat === b.fat &&
    a.carbs === b.carbs &&
    a.name === b.name
  );
}

export interface FlushResult {
  synced: number;
  dropped: number;
  remaining: number;
}

let activeFlush: Promise<FlushResult> | null = null;

export function flushOfflineQueue(userId: string): Promise<FlushResult> {
  if (activeFlush) return activeFlush;
  activeFlush = doFlushOfflineQueue(userId).finally(() => {
    activeFlush = null;
  });
  return activeFlush;
}

async function doFlushOfflineQueue(userId: string): Promise<FlushResult> {
  if (!navigator.onLine) {
    return { synced: 0, dropped: 0, remaining: getQueueCount(userId) };
  }

  let synced = 0;
  let dropped = 0;

  // 1. Тренировки: отправляем снимок, затем аккуратно вырезаем только отправленные/отброшенные id
  const workoutsSnapshot = readJson<QueuedWorkout[]>(WORKOUT_QUEUE_KEY, []).filter(
    (w) => w.user_id === userId,
  );
  const doneWorkoutIds = new Set<string>();

  for (const w of workoutsSnapshot) {
    const { error: wErr } = await supabase.from('workouts').upsert(
      {
        id: w.id,
        user_id: w.user_id,
        template_id: w.template_id,
        name: w.name,
        started_at: w.started_at,
        finished_at: w.finished_at,
      },
      { onConflict: 'id' },
    );
    if (wErr) {
      if (isPermanentDbError(wErr)) {
        console.error('flushOfflineQueue: permanent workout error, dropping:', w.id, wErr);
        doneWorkoutIds.add(w.id);
        dropped += 1;
      }
      continue;
    }

    if (w.sets.length > 0) {
      const { error: sErr } = await supabase.from('workout_sets').upsert(w.sets, {
        onConflict: 'id',
      });
      if (sErr) {
        if (isPermanentDbError(sErr)) {
          console.error('flushOfflineQueue: permanent workout_sets error, dropping:', w.id, sErr);
          doneWorkoutIds.add(w.id);
          dropped += 1;
        }
        continue;
      }
    }
    doneWorkoutIds.add(w.id);
    synced += 1;
  }
  if (doneWorkoutIds.size > 0) {
    const latestWorkouts = readJson<QueuedWorkout[]>(WORKOUT_QUEUE_KEY, []);
    writeJson(
      WORKOUT_QUEUE_KEY,
      latestWorkouts.filter((w) => !(w.user_id === userId && doneWorkoutIds.has(w.id))),
    );
  }

  // 2. Вес: удаляем только записи, значение которых не изменилось во время отправки
  const weightsSnapshot = readJson<QueuedWeight[]>(WEIGHT_QUEUE_KEY, []).filter(
    (w) => w.user_id === userId,
  );
  const doneWeightMap = new Map<string, number>();

  for (const entry of weightsSnapshot) {
    const { error } = await supabase
      .from('weight_logs')
      .upsert(entry, { onConflict: 'user_id,log_date' });
    if (error) {
      if (isPermanentDbError(error)) {
        console.error('flushOfflineQueue: permanent weight error, dropping:', entry, error);
        doneWeightMap.set(entry.log_date, entry.weight_kg);
        dropped += 1;
      }
    } else {
      doneWeightMap.set(entry.log_date, entry.weight_kg);
      synced += 1;
    }
  }
  if (doneWeightMap.size > 0) {
    const latestWeights = readJson<QueuedWeight[]>(WEIGHT_QUEUE_KEY, []);
    writeJson(
      WEIGHT_QUEUE_KEY,
      latestWeights.filter(
        (w) => !(w.user_id === userId && doneWeightMap.get(w.log_date) === w.weight_kg),
      ),
    );
  }

  // 3. Еда: удаляем только записи, которые не редактировались во время отправки
  const foodsSnapshot = readJson<QueuedFood[]>(FOOD_QUEUE_KEY, []).filter(
    (f) => f.user_id === userId,
  );
  const doneFoodMap = new Map<string, QueuedFood>();

  for (const entry of foodsSnapshot) {
    const { error } = await supabase
      .from('food_logs')
      .upsert(entry, { onConflict: 'id' });
    if (error) {
      if (isPermanentDbError(error)) {
        console.error('flushOfflineQueue: permanent food error, dropping:', entry.id, error);
        doneFoodMap.set(entry.id, entry);
        dropped += 1;
      }
    } else {
      doneFoodMap.set(entry.id, entry);
      synced += 1;
    }
  }
  if (doneFoodMap.size > 0) {
    const latestFoods = readJson<QueuedFood[]>(FOOD_QUEUE_KEY, []);
    writeJson(
      FOOD_QUEUE_KEY,
      latestFoods.filter((f) => {
        if (f.user_id !== userId) return true;
        const sent = doneFoodMap.get(f.id);
        if (!sent) return true;
        return !sameFoodSnapshot(f, sent);
      }),
    );
  }

  return {
    synced,
    dropped,
    remaining: getQueueCount(userId),
  };
}
