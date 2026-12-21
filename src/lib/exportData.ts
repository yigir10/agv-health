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
  if (/[",\n;]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export async function exportAllDataJSON(userId: string): Promise<void> {
  const [profile, exercises, templates, templateItems, workouts, sets, foods, foodLogs, weights] =
    await Promise.all([
      supabase.from('profiles').select('*').eq('user_id', userId).maybeSingle(),
      supabase.from('exercises').select('*').eq('user_id', userId),
      supabase.from('workout_templates').select('*').eq('user_id', userId),
      supabase.from('workout_template_items').select('*').eq('user_id', userId),
      supabase.from('workouts').select('*').eq('user_id', userId),
      supabase.from('workout_sets').select('*').eq('user_id', userId),
      supabase.from('foods').select('*').eq('user_id', userId),
      supabase.from('food_logs').select('*').eq('user_id', userId),
      supabase.from('weight_logs').select('*').eq('user_id', userId),
    ]);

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

  const weightRows = [
    ['date', 'weight_kg'].join(','),
    ...(weights.data ?? []).map((r) => [csvCell(r.log_date), csvCell(r.weight_kg)].join(',')),
  ];
  triggerDownload(
    `agv-health-weight-${todayISO()}.csv`,
    weightRows.join('\n'),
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
    foodRows.join('\n'),
    'text/csv;charset=utf-8',
  );
}
