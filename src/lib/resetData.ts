import { clearUserCache } from './offlineCache';
import { clearUserOfflineData } from './offlineQueue';
import { supabase } from './supabase';

interface DeleteStep {
  table: string;
  label: string;
  /** Удалять только пользовательские записи (например, добавленные упражнения, а не стандартный справочник). */
  customOnly?: boolean;
}

// Порядок важен из-за внешних ключей: сначала зависимые таблицы, потом родительские.
const DELETE_STEPS: DeleteStep[] = [
  { table: 'workout_sets', label: 'подходы тренировок' },
  { table: 'workouts', label: 'тренировки' },
  { table: 'workout_schedule', label: 'расписание тренировок' },
  { table: 'workout_template_items', label: 'упражнения в шаблонах' },
  { table: 'workout_templates', label: 'шаблоны тренировок' },
  { table: 'food_logs', label: 'дневник еды' },
  { table: 'water_logs', label: 'записи воды' },
  { table: 'weight_logs', label: 'записи веса' },
  { table: 'body_measurements', label: 'замеры тела' },
  { table: 'foods', label: 'свои продукты' },
  { table: 'exercises', label: 'добавленные упражнения', customOnly: true },
  { table: 'coach_messages', label: 'чат с Кочем' },
  { table: 'coach_memories', label: 'память Коча' },
];

/**
 * Удаляет все записи пользователя (еду, вес, тренировки, шаблоны, расписание,
 * свои продукты, добавленные упражнения, чат и память Коча). Профиль, цели,
 * тема и настройки ИИ остаются.
 */
export async function deleteAllUserData(userId: string): Promise<void> {
  for (const step of DELETE_STEPS) {
    let query = supabase.from(step.table).delete().eq('user_id', userId);
    if (step.customOnly) {
      query = query.eq('is_default', false);
    }
    const { error } = await query;
    if (error) {
      throw new Error(
        `Не удалось удалить ${step.label}: ${error.message || 'ошибка базы данных'}. Часть данных могла остаться — попробуй ещё раз.`,
      );
    }
  }
  clearUserOfflineData(userId);
  clearUserCache(userId);
}
