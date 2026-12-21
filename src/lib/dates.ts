import type { MealType, WeightLog } from '../types/database';

export function todayISO(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDaysISO(iso: string, delta: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + delta);
  const ny = dt.getFullYear();
  const nm = String(dt.getMonth() + 1).padStart(2, '0');
  const nd = String(dt.getDate()).padStart(2, '0');
  return `${ny}-${nm}-${nd}`;
}

export function formatRuDate(iso: string): string {
  const today = todayISO();
  if (iso === today) return 'Сегодня';
  if (iso === addDaysISO(today, -1)) return 'Вчера';
  if (iso === addDaysISO(today, 1)) return 'Завтра';
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
}

export function formatShortDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
}

export function defaultMealByHour(): MealType {
  const h = new Date().getHours();
  if (h < 11) return 'breakfast';
  if (h < 16) return 'lunch';
  if (h < 22) return 'dinner';
  return 'snack';
}

export const MEAL_LABELS: Record<MealType, string> = {
  breakfast: 'Завтрак',
  lunch: 'Обед',
  dinner: 'Ужин',
  snack: 'Перекус',
};

export const MEAL_ORDER: MealType[] = ['breakfast', 'lunch', 'dinner', 'snack'];

export interface WeightTrendPoint {
  log_date: string;
  label: string;
  weight_kg: number;
  trend: number;
}

export function computeWeightTrend(logs: WeightLog[]): WeightTrendPoint[] {
  const sorted = [...logs].sort((a, b) => a.log_date.localeCompare(b.log_date));
  const msDay = 86_400_000;

  return sorted.map((entry) => {
    const [y, m, d] = entry.log_date.split('-').map(Number);
    const currentMs = new Date(y, m - 1, d).getTime();
    const windowValues = sorted
      .filter((other) => {
        const [oy, om, od] = other.log_date.split('-').map(Number);
        const diffDays = (currentMs - new Date(oy, om - 1, od).getTime()) / msDay;
        return diffDays >= 0 && diffDays <= 6;
      })
      .map((x) => Number(x.weight_kg));

    const avg = windowValues.reduce((sum, v) => sum + v, 0) / windowValues.length;
    return {
      log_date: entry.log_date,
      label: formatShortDate(entry.log_date),
      weight_kg: Number(entry.weight_kg),
      trend: Math.round(avg * 100) / 100,
    };
  });
}

export const WEEKDAY_LABELS: Record<number, string> = {
  1: 'Понедельник',
  2: 'Вторник',
  3: 'Среда',
  4: 'Четверг',
  5: 'Пятница',
  6: 'Суббота',
  7: 'Воскресенье',
};

export const WEEKDAY_SHORT: Record<number, string> = {
  1: 'Пн',
  2: 'Вт',
  3: 'Ср',
  4: 'Чт',
  5: 'Пт',
  6: 'Сб',
  7: 'Вс',
};

export function getWeekdayISO(iso?: string): number {
  const [y, m, d] = (iso ?? todayISO()).split('-').map(Number);
  const day = new Date(y, m - 1, d).getDay();
  return ((day + 6) % 7) + 1;
}
