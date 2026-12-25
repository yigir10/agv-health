import type { AiProvider } from './aiFood';
import { loadAiSettingsStatus, saveAiSettings } from './aiFood';
import { todayISO } from './dates';
import { supabase } from './supabase';

function triggerDownload(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function csvCell(value: unknown): string {
  const str = String(value ?? '');
  if (/[",\n\r;]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function assertQueryOk(
  result: { error: { message?: string } | null } | null | undefined,
  label: string,
): void {
  if (result?.error) {
    throw new Error(
      `Не удалось выгрузить ${label}: ${result.error.message || 'ошибка базы данных'}`,
    );
  }
}

export async function exportAllDataJSON(userId: string): Promise<void> {
  const [
    profile,
    exercises,
    templates,
    templateItems,
    workouts,
    sets,
    foods,
    foodLogs,
    weights,
    schedule,
    memories,
    messages,
    aiStatus,
  ] = await Promise.all([
    supabase.from('profiles').select('*').eq('user_id', userId).maybeSingle(),
    supabase.from('exercises').select('*').eq('user_id', userId),
    supabase.from('workout_templates').select('*').eq('user_id', userId),
    supabase.from('workout_template_items').select('*').eq('user_id', userId),
    supabase.from('workouts').select('*').eq('user_id', userId),
    supabase.from('workout_sets').select('*').eq('user_id', userId),
    supabase.from('foods').select('*').eq('user_id', userId),
    supabase.from('food_logs').select('*').eq('user_id', userId),
    supabase.from('weight_logs').select('*').eq('user_id', userId),
    supabase.from('workout_schedule').select('*').eq('user_id', userId),
    supabase.from('coach_memories').select('*').eq('user_id', userId),
    supabase.from('coach_messages').select('*').eq('user_id', userId),
    loadAiSettingsStatus().catch(() => null),
  ]);

  assertQueryOk(profile, 'профиль');
  assertQueryOk(exercises, 'упражнения');
  assertQueryOk(templates, 'шаблоны тренировок');
  assertQueryOk(templateItems, 'упражнения шаблонов');
  assertQueryOk(workouts, 'тренировки');
  assertQueryOk(sets, 'подходы');
  assertQueryOk(foods, 'продукты');
  assertQueryOk(foodLogs, 'дневник еды');
  assertQueryOk(weights, 'вес');
  assertQueryOk(schedule, 'расписание');
  assertQueryOk(memories, 'память коуча');
  assertQueryOk(messages, 'сообщения коуча');

  const payload = {
    app: 'AGV HEALTH',
    exported_at: new Date().toISOString(),
    profile: profile.data,
    exercises: exercises.data ?? [],
    workout_templates: templates.data ?? [],
    workout_template_items: templateItems.data ?? [],
    workouts: workouts.data ?? [],
    workout_sets: sets.data ?? [],
    foods: foods.data ?? [],
    food_logs: foodLogs.data ?? [],
    weight_logs: weights.data ?? [],
    workout_schedule: schedule.data ?? [],
    coach_memories: memories.data ?? [],
    coach_messages: messages.data ?? [],
    ai_settings: aiStatus,
  };

  triggerDownload(
    `agv-health-backup-${todayISO()}.json`,
    JSON.stringify(payload, null, 2),
    'application/json;charset=utf-8',
  );
}

export async function exportWeightAndFoodCSV(userId: string): Promise<void> {
  const [weights, foodLogs] = await Promise.all([
    supabase.from('weight_logs').select('*').eq('user_id', userId).order('log_date'),
    supabase.from('food_logs').select('*').eq('user_id', userId).order('log_date'),
  ]);
  assertQueryOk(weights, 'вес для CSV');
  assertQueryOk(foodLogs, 'дневник еды для CSV');

  const weightRows = [
    ['date', 'weight_kg'].join(','),
    ...(weights.data ?? []).map((r) => [csvCell(r.log_date), csvCell(r.weight_kg)].join(',')),
  ];
  triggerDownload(
    `agv-health-weight-${todayISO()}.csv`,
    '\uFEFF' + weightRows.join('\n'),
    'text/csv;charset=utf-8',
  );

  const foodRows = [
    ['date', 'meal_type', 'name', 'grams', 'kcal', 'protein', 'fat', 'carbs'].join(','),
    ...(foodLogs.data ?? []).map((r) =>
      [
        csvCell(r.log_date),
        csvCell(r.meal_type),
        csvCell(r.name),
        csvCell(r.grams),
        csvCell(r.kcal),
        csvCell(r.protein),
        csvCell(r.fat),
        csvCell(r.carbs),
      ].join(','),
    ),
  ];
  triggerDownload(
    `agv-health-food-${todayISO()}.csv`,
    '\uFEFF' + foodRows.join('\n'),
    'text/csv;charset=utf-8',
  );
}

export interface ImportBackupResult {
  imported: number;
  tables: string[];
}

const PROFILE_ALLOWED_FIELDS = [
  'kcal_goal',
  'protein_goal',
  'fat_goal',
  'carbs_goal',
  'protein_per_kg',
  'carbs_per_kg',
  'rest_seconds',
  'theme',
  'display_name',
  'sex',
  'age',
  'height_cm',
  'goal',
  'target_weight_kg',
] as const;

const AI_PROVIDERS: AiProvider[] = ['gemini', 'openai', 'anthropic'];

type Row = Record<string, unknown>;

function isPlainObject(value: unknown): value is Row {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toObjectRows(value: unknown): Row[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is Row => isPlainObject(item));
}

const REQUIRED_IMPORT_FIELDS: Record<string, string[]> = {
  exercises: ['id', 'name'],
  workout_templates: ['id', 'name'],
  workout_template_items: ['id', 'template_id', 'exercise_id'],
  workouts: ['id', 'name', 'started_at', 'finished_at'],
  workout_sets: ['id', 'workout_id', 'exercise_id', 'set_number', 'weight', 'reps'],
  foods: ['id', 'name', 'kcal_per_100', 'protein_per_100', 'fat_per_100', 'carbs_per_100'],
  food_logs: ['id', 'log_date', 'meal_type', 'name', 'grams', 'kcal', 'protein', 'fat', 'carbs'],
  weight_logs: ['log_date', 'weight_kg'],
  workout_schedule: ['weekday', 'template_id'],
  coach_memories: ['id', 'content'],
  coach_messages: ['id', 'role', 'content'],
};

function validateImportRows(data: Row): void {
  if (data.profile !== undefined && data.profile !== null && !isPlainObject(data.profile)) {
    throw new Error('Повреждён раздел «profile»: ожидается объект профиля.');
  }
  for (const [table, required] of Object.entries(REQUIRED_IMPORT_FIELDS)) {
    const value = data[table];
    if (value === undefined || value === null) continue;
    if (!Array.isArray(value)) {
      throw new Error(`Повреждён раздел «${table}»: ожидается список записей.`);
    }
    value.forEach((raw, idx) => {
      if (!isPlainObject(raw)) {
        throw new Error(`Повреждён раздел «${table}», запись ${idx + 1}: ожидается объект.`);
      }
      for (const field of required) {
        const v = raw[field];
        if (v === undefined || v === null || v === '') {
          throw new Error(
            `Повреждён раздел «${table}», запись ${idx + 1}: нет обязательного поля «${field}».`,
          );
        }
      }
    });
  }
}

export async function importAllDataJSON(
  userId: string,
  rawText: string,
): Promise<ImportBackupResult> {
  let data: unknown;
  try {
    data = JSON.parse(rawText);
  } catch {
    throw new Error('Файл не похож на JSON-бэкап AGV HEALTH.');
  }

  if (!isPlainObject(data) || data.app !== 'AGV HEALTH') {
    throw new Error('Это не бэкап AGV HEALTH.');
  }

  // Проверяем структуру всех разделов до первой записи в базу:
  // полноценной транзакции без SQL-функции нет, поэтому ловим ошибки файла заранее.
  validateImportRows(data);

  let imported = 0;
  const tables: string[] = [];
  const partialNote = (table: string) =>
    `Импорт прервался на таблице «${table}». Предыдущие разделы уже записаны (записей: ${imported}) — исправь файл и повтори импорт.`;

  // Профиль: обновляем только разрешённые поля из файла
  const profile = data.profile;
  if (isPlainObject(profile)) {
    const patch: Row = { updated_at: new Date().toISOString() };
    for (const field of PROFILE_ALLOWED_FIELDS) {
      if (field in profile) patch[field] = profile[field];
    }
    const { error } = await supabase.from('profiles').update(patch).eq('user_id', userId);
    if (error) throw new Error('Не удалось импортировать профиль: ' + error.message);
  }

  // Обычные таблицы с id (порядок важен из-за внешних ключей)
  const idTables = [
    'exercises',
    'workout_templates',
    'workout_template_items',
    'workouts',
    'workout_sets',
    'foods',
    'food_logs',
  ] as const;
  for (const table of idTables) {
    const rows = toObjectRows(data[table]).map((r) => ({ ...r, user_id: userId }));
    if (rows.length === 0) continue;
    const { error } = await supabase.from(table).upsert(rows);
    if (error) throw new Error(`Не удалось импортировать ${table}: ${error.message}. ${partialNote(table)}`);
    imported += rows.length;
    tables.push(table);
  }

  // weight_logs: уникальность (user_id, log_date), id не переносим
  const weightRows = toObjectRows(data.weight_logs).map((r) => ({
    user_id: userId,
    log_date: r.log_date,
    weight_kg: r.weight_kg,
  }));
  if (weightRows.length > 0) {
    const { error } = await supabase
      .from('weight_logs')
      .upsert(weightRows, { onConflict: 'user_id,log_date' });
    if (error) {
      throw new Error(`Не удалось импортировать weight_logs: ${error.message}. ${partialNote('weight_logs')}`);
    }
    imported += weightRows.length;
    tables.push('weight_logs');
  }

  // workout_schedule: PK (user_id, weekday)
  const scheduleRows = toObjectRows(data.workout_schedule).map((r) => ({
    user_id: userId,
    weekday: r.weekday,
    template_id: r.template_id,
    updated_at: r.updated_at ?? new Date().toISOString(),
  }));
  if (scheduleRows.length > 0) {
    const { error } = await supabase.from('workout_schedule').upsert(scheduleRows);
    if (error) {
      throw new Error(`Не удалось импортировать workout_schedule: ${error.message}. ${partialNote('workout_schedule')}`);
    }
    imported += scheduleRows.length;
    tables.push('workout_schedule');
  }

  // coach_memories и coach_messages: вставка с пропуском дублей по id (без права UPDATE)
  for (const table of ['coach_memories', 'coach_messages'] as const) {
    const rows = toObjectRows(data[table]).map((r) => ({ ...r, user_id: userId }));
    if (rows.length === 0) continue;
    const { error } = await supabase
      .from(table)
      .upsert(rows, { onConflict: 'id', ignoreDuplicates: true });
    if (error) throw new Error(`Не удалось импортировать ${table}: ${error.message}. ${partialNote(table)}`);
    imported += rows.length;
    tables.push(table);
  }

  // Настройки ИИ: только provider/model, ключи никогда не импортируем
  const ai = data.ai_settings;
  if (isPlainObject(ai) && AI_PROVIDERS.includes(ai.provider as AiProvider)) {
    try {
      await saveAiSettings({
        provider: ai.provider as AiProvider,
        model: typeof ai.model === 'string' ? ai.model : '',
      });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      throw new Error(`Не удалось импортировать настройки ИИ: ${message}. ${partialNote('ai_settings')}`);
    }
  }

  return { imported, tables };
}
