import type { ActiveWorkoutDraft } from '../types/database';
import { supabase } from './supabase';

const DRAFT_KEY = 'agv_health_active_workout';
const WORKOUT_QUEUE_KEY = 'agv_health_workout_queue';
const WEIGHT_QUEUE_KEY = 'agv_health_weight_queue';

export interface QueuedWorkoutSet {
  id: string;
  user_id: string;
  workout_id: string;
  exercise_id: string;
  set_number: number;
  weight: number;
  reps: number;
  completed: boolean;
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

export function loadActiveDraft(): ActiveWorkoutDraft | null {
  return readJson<ActiveWorkoutDraft | null>(DRAFT_KEY, null);
}

export function saveActiveDraft(draft: ActiveWorkoutDraft): void {
  writeJson(DRAFT_KEY, draft);
}

export function clearActiveDraft(): void {
  try {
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

export function enqueueWeight(entry: QueuedWeight): void {
  const queue = readJson<QueuedWeight[]>(WEIGHT_QUEUE_KEY, []);
  const filtered = queue.filter(
    (w) => !(w.user_id === entry.user_id && w.log_date === entry.log_date),
  );
  writeJson(WEIGHT_QUEUE_KEY, [...filtered, entry]);
}

export function getQueueCount(): number {
  const wq = readJson<QueuedWorkout[]>(WORKOUT_QUEUE_KEY, []);
  const weightq = readJson<QueuedWeight[]>(WEIGHT_QUEUE_KEY, []);
  return wq.length + weightq.length;
}

export async function flushOfflineQueue(userId: string): Promise<{ synced: number; remaining: number }> {
  if (!navigator.onLine) {
    return { synced: 0, remaining: getQueueCount() };
  }

  let synced = 0;

  const workouts = readJson<QueuedWorkout[]>(WORKOUT_QUEUE_KEY, []);
  const remainingWorkouts: QueuedWorkout[] = [];

  for (const w of workouts) {
    if (w.user_id !== userId) {
      remainingWorkouts.push(w);
      continue;
    }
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
      remainingWorkouts.push(w);
      continue;
    }

    if (w.sets.length > 0) {
      const { error: sErr } = await supabase.from('workout_sets').upsert(w.sets, {
        onConflict: 'id',
      });
      if (sErr) {
        remainingWorkouts.push(w);
        continue;
      }
    }
    synced += 1;
  }
  writeJson(WORKOUT_QUEUE_KEY, remainingWorkouts);

  const weights = readJson<QueuedWeight[]>(WEIGHT_QUEUE_KEY, []);
  const remainingWeights: QueuedWeight[] = [];

  for (const entry of weights) {
    if (entry.user_id !== userId) {
      remainingWeights.push(entry);
      continue;
    }
    const { error } = await supabase
      .from('weight_logs')
      .upsert(entry, { onConflict: 'user_id,log_date' });
    if (error) {
      remainingWeights.push(entry);
    } else {
      synced += 1;
    }
  }
  writeJson(WEIGHT_QUEUE_KEY, remainingWeights);

  return { synced, remaining: remainingWorkouts.length + remainingWeights.length };
}
