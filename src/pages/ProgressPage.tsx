import { Check, Dumbbell, Pencil, Scale, Trash2, Utensils, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { SyncBanner } from '../components/SyncBanner';
import { useApp } from '../context/AppContext';
import {
  addDaysISO,
  computeWeightTrend,
  formatShortDate,
  getWeekdayISO,
  todayISO,
} from '../lib/dates';
import { fmtNum, parseNum, round1 } from '../lib/numbers';
import { cachedFetch, saveCache } from '../lib/offlineCache';
import {
  enqueueWeight,
  getQueuedFoods,
  getQueuedWeights,
  getQueuedWorkouts,
  removeQueuedWeight,
} from '../lib/offlineQueue';
import { supabase } from '../lib/supabase';
import type { BodyMeasurement, Exercise, FoodLog, WeightLog, Workout, WorkoutSet } from '../types/database';

type ProgressMode = 'weight' | 'exercises' | 'nutrition' | 'measurements';
type MeasurementField = 'waist_cm' | 'chest_cm' | 'hips_cm' | 'arm_cm' | 'thigh_cm';

const MEASUREMENT_LABELS: Record<MeasurementField, string> = {
  waist_cm: 'Талия',
  chest_cm: 'Грудь',
  hips_cm: 'Бёдра',
  arm_cm: 'Рука',
  thigh_cm: 'Бедро',
};
const MEASUREMENT_KEYS: MeasurementField[] = ['waist_cm', 'chest_cm', 'hips_cm', 'arm_cm', 'thigh_cm'];
type RangeDays = 30 | 90 | 365 | 0;

function daysBetweenISO(a: string, b: string): number {
  const [ay, am, ad] = a.split('-').map(Number);
  const [by, bm, bd] = b.split('-').map(Number);
  return Math.round(
    (new Date(by, bm - 1, bd).getTime() - new Date(ay, am - 1, ad).getTime()) / 86_400_000,
  );
}

function localDay(ts: string): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts.slice(0, 10);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatForecastDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function ProgressPage() {
  const { user, profile, refreshProfile, dataVersion, showToast, syncNow } = useApp();
  const [mode, setMode] = useState<ProgressMode>('weight');
  const [rangeDays, setRangeDays] = useState<RangeDays>(30);

  const [weights, setWeights] = useState<WeightLog[]>([]);
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [sets, setSets] = useState<WorkoutSet[]>([]);
  const [selectedExId, setSelectedExId] = useState<string>('');
  const [foodLogs, setFoodLogs] = useState<FoodLog[]>([]);
  const [workouts, setWorkouts] = useState<Workout[]>([]);
  const [newWeightDate, setNewWeightDate] = useState(() => todayISO());
  const [newWeight, setNewWeight] = useState('');
  const [addingWeight, setAddingWeight] = useState(false);
  const [editWeightId, setEditWeightId] = useState<string | null>(null);
  const [editWeightDate, setEditWeightDate] = useState('');
  const [editWeightValue, setEditWeightValue] = useState('');
  const [savingWeightEdit, setSavingWeightEdit] = useState(false);
  const [weightHistoryLimit, setWeightHistoryLimit] = useState(30);
  const [showGoalLine, setShowGoalLine] = useState(true);
  const [measurements, setMeasurements] = useState<BodyMeasurement[]>([]);
  const [measField, setMeasField] = useState<MeasurementField>('waist_cm');
  const [measDate, setMeasDate] = useState(() => todayISO());
  const [measWaist, setMeasWaist] = useState('');
  const [measChest, setMeasChest] = useState('');
  const [measHips, setMeasHips] = useState('');
  const [measArm, setMeasArm] = useState('');
  const [measThigh, setMeasThigh] = useState('');
  const [savingMeas, setSavingMeas] = useState(false);

  const deltaTone = (delta: number | null): string => {
    if (delta === null || Math.abs(delta) <= 0.05) return 'text-muted';
    const goal = profile?.goal ?? null;
    if (goal === 'lose') return delta < 0 ? 'text-ok' : 'text-danger';
    if (goal === 'gain') return delta > 0 ? 'text-ok' : 'text-danger';
    return 'text-accent';
  };

  const loadData = useCallback(async () => {
    if (!user) return;
    const cutoff30 = addDaysISO(todayISO(), -29);
    const [wRes, exRes, sRes, foodRes, workoutRes, measRes] = await Promise.all([
      cachedFetch<WeightLog[]>(user.id, 'progress_weights', () =>
        supabase.from('weight_logs').select('*').eq('user_id', user.id).order('log_date'),
      ),
      cachedFetch<Exercise[]>(user.id, 'progress_exercises', () =>
        supabase.from('exercises').select('*').eq('user_id', user.id).order('name'),
      ),
      cachedFetch<WorkoutSet[]>(user.id, 'progress_sets', async () => {
        const PAGE = 1000;
        const MAX = 20000;
        const all: WorkoutSet[] = [];
        for (let from = 0; from < MAX; from += PAGE) {
          const { data, error } = await supabase
            .from('workout_sets')
            .select('*')
            .eq('user_id', user.id)
            .eq('completed', true)
            .order('created_at')
            .range(from, from + PAGE - 1);
          if (error) return { data: all.length > 0 ? all : null, error };
          const rows = (data ?? []) as WorkoutSet[];
          all.push(...rows);
          if (rows.length < PAGE) break;
        }
        return { data: all, error: null };
      }),
      cachedFetch<FoodLog[]>(user.id, 'progress_food_logs', () =>
        supabase
          .from('food_logs')
          .select('*')
          .eq('user_id', user.id)
          .gte('log_date', cutoff30)
          .order('log_date'),
      ),
      cachedFetch<Workout[]>(user.id, 'progress_workouts', () =>
        supabase
          .from('workouts')
          .select('*')
          .eq('user_id', user.id)
          .order('finished_at', { ascending: false })
          .limit(60),
      ),
      cachedFetch<BodyMeasurement[]>(user.id, 'progress_measurements', () =>
        supabase
          .from('body_measurements')
          .select('*')
          .eq('user_id', user.id)
          .order('log_date', { ascending: true }),
      ),
    ]);

    if (measRes.data) setMeasurements(measRes.data);

    const queuedWeights = getQueuedWeights(user.id);
    if (wRes.data || queuedWeights.length > 0) {
      const queuedDates = new Set(queuedWeights.map((q) => q.log_date));
      const mergedWeights: WeightLog[] = [
        ...(wRes.data ?? []).filter((w) => !queuedDates.has(w.log_date)),
        ...queuedWeights.map((q) => ({
          id: `queued-${q.log_date}`,
          user_id: q.user_id,
          log_date: q.log_date,
          weight_kg: q.weight_kg,
          created_at: '',
        })),
      ].sort((a, b) => a.log_date.localeCompare(b.log_date));
      setWeights(mergedWeights);
    }
    if (exRes.data) setExercises(exRes.data);

    const queuedWorkouts = getQueuedWorkouts(user.id);
    const queuedSetRows: WorkoutSet[] = queuedWorkouts.flatMap((w) =>
      w.sets.map((s) => ({
        id: s.id,
        user_id: s.user_id,
        workout_id: s.workout_id,
        exercise_id: s.exercise_id,
        set_number: s.set_number,
        weight: s.weight,
        reps: s.reps,
        completed: s.completed,
        created_at: s.created_at ?? w.finished_at,
      })),
    );
    if (sRes.data || queuedSetRows.length > 0) {
      const queuedSetIds = new Set(queuedSetRows.map((s) => s.id));
      const mergedSets = [
        ...(sRes.data ?? []).filter((s) => !queuedSetIds.has(s.id)),
        ...queuedSetRows,
      ];
      setSets(mergedSets);
      const usedIds = Array.from(new Set(mergedSets.map((x) => x.exercise_id)));
      if (usedIds.length > 0) {
        setSelectedExId((prev) => prev || usedIds[0]);
      }
    }

    const queuedFoods = getQueuedFoods(user.id).filter((f) => f.log_date >= cutoff30);
    if (foodRes.data || queuedFoods.length > 0) {
      const queuedFoodIds = new Set(queuedFoods.map((f) => f.id));
      setFoodLogs([
        ...(foodRes.data ?? []).filter((f) => !queuedFoodIds.has(f.id)),
        ...queuedFoods,
      ]);
    }

    const queuedWorkoutRows: Workout[] = queuedWorkouts.map((w) => ({
      id: w.id,
      user_id: w.user_id,
      template_id: w.template_id,
      name: w.name,
      started_at: w.started_at,
      finished_at: w.finished_at,
      created_at: w.finished_at,
    }));
    if (workoutRes.data || queuedWorkoutRows.length > 0) {
      const serverWorkouts = workoutRes.data ?? [];
      const serverIds = new Set(serverWorkouts.map((w) => w.id));
      setWorkouts(
        [
          ...queuedWorkoutRows.filter((w) => !serverIds.has(w.id)),
          ...serverWorkouts,
        ]
          .sort((a, b) => b.finished_at.localeCompare(a.finished_at))
          .slice(0, 60),
      );
    }
  }, [user]);

  useEffect(() => {
    void loadData();
  }, [loadData, dataVersion]);

  const filteredTrend = useMemo(() => {
    const allTrend = computeWeightTrend(weights);
    if (rangeDays === 0) return allTrend;
    const cutoff = addDaysISO(todayISO(), -rangeDays);
    return allTrend.filter((p) => p.log_date >= cutoff);
  }, [weights, rangeDays]);

  const latestTrend = filteredTrend[filteredTrend.length - 1];
  const firstTrend = filteredTrend[0];
  const trendDelta =
    latestTrend && firstTrend ? latestTrend.trend - firstTrend.trend : null;

  const deleteWeight = async (w: WeightLog) => {
    if (!user) return;
    if (!window.confirm('Удалить запись веса?')) return;
    if (w.id.startsWith('queued-')) {
      removeQueuedWeight(user.id, w.log_date);
      setWeights((prev) => prev.filter((x) => x.id !== w.id));
      showToast('Запись удалена из очереди', 'info');
      void syncNow();
      return;
    }
    if (!navigator.onLine) {
      showToast('Для удаления записи нужен интернет', 'info');
      return;
    }
    const { error } = await supabase
      .from('weight_logs')
      .delete()
      .eq('id', w.id)
      .eq('user_id', user.id);
    if (error) {
      showToast('Не удалось удалить запись веса', 'error');
      return;
    }
    setWeights((prev) => {
      const next = prev.filter((x) => x.id !== w.id);
      saveCache(user.id, 'progress_weights', next.filter((x) => !x.id.startsWith('queued-')));
      return next;
    });
    saveCache(user.id, `weight_day_${w.log_date}`, null);
    await refreshProfile();
  };

  const addWeightForDate = async () => {
    if (!user) return;
    const val = round1(parseNum(newWeight));
    if (val < 20 || val > 350) {
      showToast('Введи корректный вес в кг', 'info');
      return;
    }
    if (!newWeightDate) {
      showToast('Выбери дату', 'info');
      return;
    }
    const applyLocalWeight = (queued: boolean) => {
      const item: WeightLog = {
        id: queued ? `queued-${newWeightDate}` : `local-${newWeightDate}`,
        user_id: user.id,
        log_date: newWeightDate,
        weight_kg: val,
        created_at: new Date().toISOString(),
      };
      setWeights((prev) => {
        const next = [...prev.filter((x) => x.log_date !== newWeightDate), item].sort((a, b) =>
          a.log_date.localeCompare(b.log_date),
        );
        if (!queued) {
          saveCache(user.id, 'progress_weights', next.filter((x) => !x.id.startsWith('queued-')));
        }
        return next;
      });
      saveCache(user.id, `weight_day_${newWeightDate}`, { weight_kg: val });
      setNewWeight('');
    };

    if (!navigator.onLine) {
      removeQueuedWeight(user.id, newWeightDate);
      enqueueWeight({ user_id: user.id, log_date: newWeightDate, weight_kg: val });
      applyLocalWeight(true);
      showToast('Нет сети — вес сохранён в очередь', 'info');
      void syncNow();
      return;
    }

    setAddingWeight(true);
    const { error } = await supabase
      .from('weight_logs')
      .upsert(
        { user_id: user.id, log_date: newWeightDate, weight_kg: val },
        { onConflict: 'user_id,log_date' },
      );
    setAddingWeight(false);
    if (error) {
      removeQueuedWeight(user.id, newWeightDate);
      enqueueWeight({ user_id: user.id, log_date: newWeightDate, weight_kg: val });
      applyLocalWeight(true);
      showToast('Сохранено локально, отправим позже', 'info');
      void syncNow();
      return;
    }
    applyLocalWeight(false);
    showToast('Вес сохранён', 'ok');
    await refreshProfile();
    void loadData();
  };

  const startEditWeight = (w: WeightLog) => {
    setEditWeightId(w.id);
    setEditWeightDate(w.log_date);
    setEditWeightValue(String(Number(w.weight_kg)));
  };

  const saveWeightEdit = async (w: WeightLog) => {
    if (!user) return;
    const val = round1(parseNum(editWeightValue));
    if (val < 20 || val > 350) {
      showToast('Введи корректный вес в кг', 'info');
      return;
    }
    if (!editWeightDate) {
      showToast('Выбери дату', 'info');
      return;
    }
    const sameDateOther = weights.find((x) => x.id !== w.id && x.log_date === editWeightDate);
    if (sameDateOther) {
      showToast('На эту дату уже есть другая запись веса', 'info');
      return;
    }
    if (w.id.startsWith('queued-')) {
      removeQueuedWeight(user.id, w.log_date);
      enqueueWeight({ user_id: user.id, log_date: editWeightDate, weight_kg: val });
      setWeights((prev) =>
        prev
          .map((x) =>
            x.id === w.id
              ? { ...x, id: `queued-${editWeightDate}`, log_date: editWeightDate, weight_kg: val }
              : x,
          )
          .sort((a, b) => a.log_date.localeCompare(b.log_date)),
      );
      setEditWeightId(null);
      showToast('Запись в очереди обновлена', 'ok');
      void syncNow();
      return;
    }
    if (!navigator.onLine) {
      showToast('Для изменения этой записи нужен интернет', 'info');
      return;
    }
    setSavingWeightEdit(true);
    const { error } = await supabase
      .from('weight_logs')
      .update({ log_date: editWeightDate, weight_kg: val })
      .eq('id', w.id)
      .eq('user_id', user.id);
    setSavingWeightEdit(false);
    if (error) {
      showToast('Не удалось сохранить запись веса', 'error');
      return;
    }
    setWeights((prev) => {
      const next = prev
        .map((x) => (x.id === w.id ? { ...x, log_date: editWeightDate, weight_kg: val } : x))
        .sort((a, b) => a.log_date.localeCompare(b.log_date));
      saveCache(user.id, 'progress_weights', next.filter((x) => !x.id.startsWith('queued-')));
      return next;
    });
    if (editWeightDate !== w.log_date) {
      saveCache(user.id, `weight_day_${w.log_date}`, null);
    }
    saveCache(user.id, `weight_day_${editWeightDate}`, { weight_kg: val });
    setEditWeightId(null);
    showToast('Запись веса сохранена', 'ok');
    await refreshProfile();
  };

  const usedExercises = useMemo(() => {
    const ids = new Set(sets.map((s) => s.exercise_id));
    return exercises.filter((e) => ids.has(e.id));
  }, [exercises, sets]);

  const exerciseChart = useMemo(() => {
    if (!selectedExId) {
      return {
        points: [] as Array<{ label: string; maxWeight: number }>,
        pr: null as null | { weight: number; reps: number },
        weeklyVolume: [] as Array<{ label: string; volume: number }>,
        progressPct: null as number | null,
      };
    }
    const exSets = sets.filter((s) => s.exercise_id === selectedExId);
    const byDay = new Map<string, number>();
    const byWeek = new Map<string, number>();
    let best: { weight: number; reps: number } | null = null;

    for (const s of exSets) {
      const day = localDay(s.created_at);
      const w = Number(s.weight);
      const r = Number(s.reps);
      if ((byDay.get(day) ?? -1) < w) {
        byDay.set(day, w);
      }
      const weekStart = addDaysISO(day, -(getWeekdayISO(day) - 1));
      byWeek.set(weekStart, (byWeek.get(weekStart) ?? 0) + w * r);
      if (!best || w > best.weight || (w === best.weight && r > best.reps)) {
        best = { weight: w, reps: r };
      }
    }

    const points = Array.from(byDay.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([day, maxWeight]) => ({
        label: formatShortDate(day),
        maxWeight,
      }));

    const weeklyVolume = Array.from(byWeek.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-12)
      .map(([week, volume]) => ({
        label: formatShortDate(week),
        volume: Math.round(volume),
      }));

    let progressPct: number | null = null;
    if (points.length >= 2) {
      const firstWeight = points[0].maxWeight;
      const lastWeight = points[points.length - 1].maxWeight;
      if (firstWeight > 0) {
        progressPct = Math.round(((lastWeight - firstWeight) / firstWeight) * 100);
      }
    }

    return { points, pr: best, weeklyVolume, progressPct };
  }, [sets, selectedExId]);

  const targetWeight =
    profile?.target_weight_kg != null ? Number(profile.target_weight_kg) : null;

  const bmi = useMemo(() => {
    const heightCm = profile?.height_cm != null ? Number(profile.height_cm) : null;
    const currentWeight = latestTrend?.weight_kg ?? latestTrend?.trend ?? null;
    if (!heightCm || heightCm <= 0 || currentWeight == null) return null;
    const meters = heightCm / 100;
    const raw = currentWeight / (meters * meters);
    if (!Number.isFinite(raw)) return null;
    const value = Math.round(raw * 10) / 10;
    let label = 'Норма';
    if (value < 18.5) label = 'Недостаток веса';
    else if (value < 25) label = 'Норма';
    else if (value < 30) label = 'Избыток веса';
    else label = 'Ожирение';
    return { value, label };
  }, [profile?.height_cm, latestTrend]);

  const goalForecast = useMemo(() => {
    if (targetWeight == null) {
      return { value: '—', hint: 'Укажи желаемый вес в «Настройках» → «Профиль»' };
    }
    if (!latestTrend || !firstTrend || filteredTrend.length < 2) {
      return { value: '—', hint: 'Нужно больше записей веса для прогноза' };
    }
    const diffNow = targetWeight - latestTrend.trend;
    if (Math.abs(diffNow) <= 0.3) {
      return { value: 'Цель достигнута', hint: `Сейчас ${fmtNum(latestTrend.trend)} кг` };
    }
    const days = daysBetweenISO(firstTrend.log_date, latestTrend.log_date);
    if (days <= 0) {
      return { value: '—', hint: 'Нужно больше записей веса для прогноза' };
    }
    const rate = (latestTrend.trend - firstTrend.trend) / days;
    if (Math.abs(rate) < 0.005) {
      return { value: '—', hint: 'Тренд пока стоит на месте' };
    }
    if ((diffNow > 0 && rate < 0) || (diffNow < 0 && rate > 0)) {
      return { value: '—', hint: 'Тренд идёт не к цели' };
    }
    const daysNeeded = Math.ceil(Math.abs(diffNow / rate));
    if (daysNeeded > 730) {
      return { value: '—', hint: 'Слишком медленный тренд для прогноза' };
    }
    const forecastDate = addDaysISO(latestTrend.log_date, daysNeeded);
    return {
      value: formatForecastDate(forecastDate),
      hint: `Темп ${fmtNum(Math.abs(rate) * 7)} кг в неделю`,
    };
  }, [targetWeight, latestTrend, firstTrend, filteredTrend]);

  const monthSummary = useMemo(() => {
    const cutoff = addDaysISO(todayISO(), -29);
    const monthWeights = weights
      .filter((w) => w.log_date >= cutoff)
      .sort((a, b) => a.log_date.localeCompare(b.log_date));
    const weightChange =
      monthWeights.length >= 2
        ? Number(monthWeights[monthWeights.length - 1].weight_kg) -
          Number(monthWeights[0].weight_kg)
        : null;

    const byDay = new Map<string, { kcal: number; protein: number }>();
    for (const r of foodLogs) {
      if (r.log_date < cutoff) continue;
      const cur = byDay.get(r.log_date) ?? { kcal: 0, protein: 0 };
      cur.kcal += Number(r.kcal);
      cur.protein += Number(r.protein);
      byDay.set(r.log_date, cur);
    }
    const daysLogged = byDay.size;
    let avgKcal: number | null = null;
    let avgProtein: number | null = null;
    if (daysLogged > 0) {
      let kcalSum = 0;
      let proteinSum = 0;
      for (const v of byDay.values()) {
        kcalSum += v.kcal;
        proteinSum += v.protein;
      }
      avgKcal = Math.round(kcalSum / daysLogged);
      avgProtein = Math.round(proteinSum / daysLogged);
    }

    const workouts30 = workouts.filter((w) => localDay(w.finished_at) >= cutoff).length;
    const volume30 = Math.round(
      sets
        .filter((s) => localDay(s.created_at) >= cutoff)
        .reduce((sum, s) => sum + Number(s.weight) * Number(s.reps), 0),
    );

    return { weightChange, avgKcal, avgProtein, daysLogged, workouts30, volume30 };
  }, [weights, foodLogs, workouts, sets]);

  const kcalGoal = profile?.kcal_goal ?? 2200;

  const nutritionDays = useMemo(() => {
    const byDay = new Map<string, { kcal: number; protein: number; fat: number; carbs: number }>();
    for (const r of foodLogs) {
      const cur = byDay.get(r.log_date) ?? { kcal: 0, protein: 0, fat: 0, carbs: 0 };
      cur.kcal += Number(r.kcal);
      cur.protein += Number(r.protein);
      cur.fat += Number(r.fat);
      cur.carbs += Number(r.carbs);
      byDay.set(r.log_date, cur);
    }
    const days: Array<{ day: string; label: string; kcal: number; protein: number; fat: number; carbs: number; hasLogs: boolean }> = [];
    for (let i = 13; i >= 0; i -= 1) {
      const day = addDaysISO(todayISO(), -i);
      const v = byDay.get(day);
      days.push({
        day,
        label: formatShortDate(day),
        kcal: Math.round(v?.kcal ?? 0),
        protein: Math.round(v?.protein ?? 0),
        fat: Math.round(v?.fat ?? 0),
        carbs: Math.round(v?.carbs ?? 0),
        hasLogs: Boolean(v),
      });
    }
    return days;
  }, [foodLogs]);

  const nutritionSummary = useMemo(() => {
    const last7 = nutritionDays.slice(-7);
    const logged = last7.filter((d) => d.hasLogs);
    if (logged.length === 0) {
      return { daysLogged: 0, avgKcal: null as number | null, avgProtein: null as number | null, daysOnTarget: 0 };
    }
    const avgKcal = Math.round(logged.reduce((s, d) => s + d.kcal, 0) / logged.length);
    const avgProtein = Math.round(logged.reduce((s, d) => s + d.protein, 0) / logged.length);
    const daysOnTarget = logged.filter(
      (d) => d.kcal >= kcalGoal * 0.85 && d.kcal <= kcalGoal * 1.1,
    ).length;
    return { daysLogged: logged.length, avgKcal, avgProtein, daysOnTarget };
  }, [nutritionDays, kcalGoal]);

  const trainingSummary = useMemo(() => {
    const weekCutoff = addDaysISO(todayISO(), -6);
    const workoutsLast7 = workouts.filter((w) => localDay(w.finished_at) >= weekCutoff).length;
    const volumeLast7 = sets
      .filter((s) => localDay(s.created_at) >= weekCutoff)
      .reduce((sum, s) => sum + Number(s.weight) * Number(s.reps), 0);
    // Серия активных недель подряд (не сбрасывается в обычные дни отдыха)
    const weekStarts = new Set(
      workouts.map((w) => {
        const day = localDay(w.finished_at);
        return addDaysISO(day, -(getWeekdayISO(day) - 1));
      }),
    );
    let weekStreak = 0;
    let cursor = addDaysISO(todayISO(), -(getWeekdayISO(todayISO()) - 1));
    if (!weekStarts.has(cursor)) cursor = addDaysISO(cursor, -7);
    while (weekStarts.has(cursor)) {
      weekStreak += 1;
      cursor = addDaysISO(cursor, -7);
    }
    return { workoutsLast7, volumeLast7: Math.round(volumeLast7), weekStreak };
  }, [workouts, sets]);

  const saveMeasurement = async () => {
    if (!user || savingMeas) return;
    if (!navigator.onLine) {
      showToast('Для сохранения замеров нужен интернет', 'info');
      return;
    }
    const optNum = (raw: string, min: number, max: number): number | null => {
      if (!raw.trim()) return null;
      const n = round1(parseNum(raw));
      if (n < min || n > max) return null;
      return n;
    };
    const row = {
      user_id: user.id,
      log_date: measDate || todayISO(),
      waist_cm: optNum(measWaist, 20, 250),
      chest_cm: optNum(measChest, 20, 250),
      hips_cm: optNum(measHips, 20, 250),
      arm_cm: optNum(measArm, 10, 100),
      thigh_cm: optNum(measThigh, 15, 150),
    };
    if (
      row.waist_cm == null &&
      row.chest_cm == null &&
      row.hips_cm == null &&
      row.arm_cm == null &&
      row.thigh_cm == null
    ) {
      showToast('Заполни хотя бы один замер', 'info');
      return;
    }
    setSavingMeas(true);
    try {
      const { data, error } = await supabase
        .from('body_measurements')
        .upsert(row, { onConflict: 'user_id,log_date' })
        .select('*')
        .single();
      if (error || !data) {
        showToast('Не удалось сохранить замеры', 'error');
        return;
      }
      setMeasurements((prev) => {
        const saved = data as BodyMeasurement;
        const next = [...prev.filter((m) => m.log_date !== saved.log_date), saved].sort((a, b) =>
          a.log_date.localeCompare(b.log_date),
        );
        saveCache(user.id, 'progress_measurements', next);
        return next;
      });
      setMeasWaist('');
      setMeasChest('');
      setMeasHips('');
      setMeasArm('');
      setMeasThigh('');
      showToast('Замеры сохранены', 'ok');
    } finally {
      setSavingMeas(false);
    }
  };

  const deleteMeasurement = async (id: string) => {
    if (!user) return;
    if (!window.confirm('Удалить запись замеров?')) return;
    if (!navigator.onLine) {
      showToast('Для удаления замеров нужен интернет', 'info');
      return;
    }
    const { error } = await supabase
      .from('body_measurements')
      .delete()
      .eq('id', id)
      .eq('user_id', user.id);
    if (error) {
      showToast('Не удалось удалить замеры', 'error');
      return;
    }
    setMeasurements((prev) => {
      const next = prev.filter((m) => m.id !== id);
      saveCache(user.id, 'progress_measurements', next);
      return next;
    });
  };

  const measurementPoints = useMemo(() => {
    return measurements
      .filter((m) => m[measField] != null)
      .map((m) => ({
        label: formatShortDate(m.log_date),
        value: Number(m[measField]),
      }));
  }, [measurements, measField]);

  const chartTooltip = {
    backgroundColor: 'var(--surface-2)',
    border: '1px solid var(--border-strong)',
    borderRadius: 14,
    color: 'var(--text)',
    fontSize: 12,
    padding: '8px 12px',
    boxShadow: '0 12px 30px -12px rgba(0, 0, 0, 0.85)',
  } as const;

  const axisProps = { stroke: 'var(--faint)', fontSize: 11, tickLine: false, axisLine: false } as const;

  return (
    <div className="max-w-lg mx-auto px-4 pt-4 pb-nav-safe pt-safe space-y-4 page-enter">
      <h1 className="text-[30px] font-bold leading-tight">Прогресс</h1>

      <SyncBanner />

      <div className="segmented grid-cols-4" role="tablist" aria-label="Раздел прогресса">
        {(
          [
            { id: 'weight', label: 'Вес' },
            { id: 'exercises', label: 'Зал' },
            { id: 'nutrition', label: 'Еда' },
            { id: 'measurements', label: 'Замеры' },
          ] as Array<{ id: ProgressMode; label: string }>
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={mode === t.id}
            onClick={() => setMode(t.id)}
            className={`segmented-item ${mode === t.id ? 'segmented-item-active' : ''}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {mode === 'weight' ? (
        <div className="space-y-4">
          <div className="segmented grid-cols-4" role="group" aria-label="Период">
            {([
              { id: 30, label: '30 дней' },
              { id: 90, label: '90 дней' },
              { id: 365, label: 'Год' },
              { id: 0, label: 'Всё' },
            ] as Array<{ id: RangeDays; label: string }>).map((r) => (
              <button
                key={r.id}
                type="button"
                aria-pressed={rangeDays === r.id}
                onClick={() => setRangeDays(r.id)}
                className={`segmented-item ${rangeDays === r.id ? 'segmented-item-active' : ''}`}
              >
                {r.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3 tabular-nums">
            <div className="card !p-4">
              <div className="text-xs text-muted">Среднее за 7 дней</div>
              <div className="text-[26px] font-bold leading-none mt-2">
                {latestTrend ? (
                  <>
                    {fmtNum(latestTrend.trend)}
                    <span className="text-sm font-medium text-muted ml-1">кг</span>
                  </>
                ) : (
                  '—'
                )}
              </div>
            </div>
            <div className="card !p-4">
              <div className="text-xs text-muted">Динамика тренда</div>
              <div className="text-[26px] font-bold leading-none mt-2">
                {trendDelta !== null ? (
                  <span className={deltaTone(trendDelta)}>
                    {trendDelta < -0.05 ? '↓' : trendDelta > 0.05 ? '↑' : '→'}{' '}
                    {fmtNum(Math.abs(trendDelta))}
                    <span className="text-sm font-medium text-muted ml-1">кг</span>
                  </span>
                ) : (
                  '—'
                )}
              </div>
            </div>
            <div className="card !p-4">
              <div className="text-xs text-muted">ИМТ</div>
              <div className="text-[26px] font-bold leading-none mt-2">{bmi ? fmtNum(bmi.value) : '—'}</div>
              <div className="text-[11px] text-muted mt-1.5 leading-snug">
                {bmi ? bmi.label : 'Укажи рост в «Настройках» → «Профиль»'}
              </div>
            </div>
            <div className="card !p-4">
              <div className="text-xs text-muted">Прогноз цели</div>
              <div className="text-[17px] font-bold leading-tight mt-2">{goalForecast.value}</div>
              <div className="text-[11px] text-muted mt-1.5 leading-snug">{goalForecast.hint}</div>
            </div>
          </div>

          <div className="card !p-4">
            <div className="flex items-center justify-between gap-2 mb-2">
              <h2 className="section-title">Динамика веса</h2>
              <div className="flex items-center gap-3 text-[11px] text-muted">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full" style={{ background: 'var(--accent)' }} />
                  Тренд 7д
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full" style={{ background: 'var(--muted)' }} />
                  Вес
                </span>
              </div>
            </div>
            {filteredTrend.length === 0 ? (
              <div className="h-56 flex items-center justify-center text-sm text-muted text-center leading-relaxed px-4">
                Запиши вес на экране «Сегодня», чтобы увидеть график и 7-дневный тренд.
              </div>
            ) : (
              <div className="h-60 -mx-1">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={filteredTrend} margin={{ top: 8, right: 8, bottom: 0, left: -22 }}>
                    <defs>
                      <linearGradient id="weightTrendFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.3} />
                        <stop offset="100%" stopColor="var(--accent)" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="rgba(255,255,255,0.055)" vertical={false} />
                    <XAxis dataKey="label" {...axisProps} minTickGap={28} />
                    <YAxis
                      {...axisProps}
                      domain={[
                        (dataMin: number) =>
                          showGoalLine && targetWeight != null
                            ? Math.floor(Math.min(dataMin, targetWeight) - 2)
                            : Math.floor(dataMin - 1),
                        (dataMax: number) =>
                          showGoalLine && targetWeight != null
                            ? Math.ceil(Math.max(dataMax, targetWeight) + 2)
                            : Math.ceil(dataMax + 1),
                      ]}
                      width={44}
                    />
                    <Tooltip contentStyle={chartTooltip} cursor={{ stroke: 'var(--border-strong)' }} />
                    <Area
                      type="monotone"
                      dataKey="weight_kg"
                      name="Вес"
                      stroke="var(--muted)"
                      strokeWidth={1.5}
                      fill="transparent"
                      dot={false}
                    />
                    <Area
                      type="monotone"
                      dataKey="trend"
                      name="Тренд 7д"
                      stroke="var(--accent)"
                      strokeWidth={2.5}
                      fill="url(#weightTrendFill)"
                      dot={false}
                      activeDot={{ r: 4, fill: 'var(--accent)', stroke: 'var(--bg)', strokeWidth: 2 }}
                    />
                    {showGoalLine && targetWeight != null && (
                      <ReferenceLine
                        y={targetWeight}
                        stroke="var(--ok)"
                        strokeDasharray="4 4"
                        ifOverflow="extendDomain"
                        label={{
                          value: `Цель ${fmtNum(targetWeight)} кг`,
                          position: 'insideTopRight',
                          fill: 'var(--ok)',
                          fontSize: 11,
                        }}
                      />
                    )}
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
            {targetWeight != null && filteredTrend.length > 0 && (
              <div className="mt-2 flex items-center justify-between gap-2">
                <p className="text-[11px] text-muted leading-relaxed">
                  Пунктир — цель {fmtNum(targetWeight)} кг.
                </p>
                <button
                  type="button"
                  onClick={() => setShowGoalLine((v) => !v)}
                  className="min-h-[36px] px-2.5 rounded-xl border border-border bg-surface-2 text-[11px] font-medium text-text-soft shrink-0"
                >
                  {showGoalLine ? 'Масштаб крупно' : 'Показать с целью'}
                </button>
              </div>
            )}
          </div>

          <section className="card space-y-3.5">
            <div className="flex items-center gap-2.5">
              <span className="w-9 h-9 rounded-xl bg-accent-soft flex items-center justify-center text-accent">
                <Scale className="w-[18px] h-[18px]" strokeWidth={2.2} />
              </span>
              <span className="text-[15px] font-semibold">Записать вес за дату</span>
            </div>
            <div className="flex gap-2">
              <input
                type="date"
                className="field flex-1 min-w-0"
                value={newWeightDate}
                max={todayISO()}
                onChange={(e) => setNewWeightDate(e.target.value || todayISO())}
                aria-label="Дата веса"
              />
              <input
                className="field w-24 shrink-0 tabular-nums"
                inputMode="decimal"
                placeholder="кг"
                value={newWeight}
                onChange={(e) => setNewWeight(e.target.value)}
                aria-label="Вес в кг"
              />
            </div>
            <button
              type="button"
              className="btn-primary w-full"
              disabled={addingWeight || !newWeight.trim()}
              onClick={() => void addWeightForDate()}
            >
              {addingWeight ? 'Сохраняю...' : 'Сохранить вес'}
            </button>
          </section>

          <section className="card space-y-3 tabular-nums">
            <div className="flex items-center justify-between gap-2">
              <h2 className="section-title">Сводка за 30 дней</h2>
              {monthSummary.weightChange !== null && (
                <span className={`pill bg-surface-2 border border-border ${deltaTone(monthSummary.weightChange)}`}>
                  вес {monthSummary.weightChange > 0 ? '+' : ''}
                  {fmtNum(monthSummary.weightChange)} кг
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-3">
              <div>
                <div className="text-[11px] text-muted">Средние ккал (дни с едой)</div>
                <div className="text-[15px] font-semibold mt-0.5">
                  {monthSummary.avgKcal !== null ? `${monthSummary.avgKcal} ккал` : '—'}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-muted">Средний белок</div>
                <div className="text-[15px] font-semibold mt-0.5">
                  {monthSummary.avgProtein !== null ? `${monthSummary.avgProtein} г` : '—'}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-muted">Тренировок</div>
                <div className="text-[15px] font-semibold mt-0.5">{monthSummary.workouts30}</div>
              </div>
              <div>
                <div className="text-[11px] text-muted">Объём, кг поднято</div>
                <div className="text-[15px] font-semibold mt-0.5">{fmtNum(monthSummary.volume30)}</div>
              </div>
            </div>
          </section>

          {weights.length > 0 && (
            <section className="card space-y-1">
              <h2 className="section-title mb-2">История записей</h2>
              <div className="divide-y divide-border max-h-80 overflow-y-auto -mx-1 px-1">
                {[...weights].reverse().slice(0, weightHistoryLimit).map((w) => (
                  <div key={w.id} className="py-1.5 tabular-nums">
                    {editWeightId === w.id ? (
                      <div className="space-y-2 py-1">
                        <div className="flex gap-2">
                          <input
                            type="date"
                            className="field flex-1 min-w-0"
                            value={editWeightDate}
                            max={todayISO()}
                            onChange={(e) => setEditWeightDate(e.target.value)}
                            aria-label="Дата записи веса"
                          />
                          <input
                            className="field w-20 shrink-0 px-2 text-center"
                            inputMode="decimal"
                            value={editWeightValue}
                            onChange={(e) => setEditWeightValue(e.target.value)}
                            aria-label="Вес в кг"
                          />
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            className="btn-primary flex-1 text-sm"
                            disabled={savingWeightEdit}
                            onClick={() => void saveWeightEdit(w)}
                          >
                            <Check className="w-4 h-4" />
                            {savingWeightEdit ? 'Сохраняю...' : 'Сохранить'}
                          </button>
                          <button
                            type="button"
                            className="btn-secondary px-3"
                            onClick={() => setEditWeightId(null)}
                            aria-label="Отменить редактирование"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[13px] text-muted">
                          {formatShortDate(w.log_date)}
                          {w.id.startsWith('queued-') && (
                            <span className="text-accent"> · ждёт отправки</span>
                          )}
                        </span>
                        <div className="flex items-center gap-0.5">
                          <span className="text-sm font-semibold mr-1">
                            {fmtNum(w.weight_kg)} кг
                          </span>
                          <button
                            type="button"
                            onClick={() => startEditWeight(w)}
                            className="w-11 h-11 rounded-xl text-muted flex items-center justify-center"
                            aria-label="Изменить запись веса"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void deleteWeight(w)}
                            className="w-11 h-11 rounded-xl text-muted flex items-center justify-center"
                            aria-label="Удалить запись веса"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
              {weights.length > weightHistoryLimit && (
                <button
                  type="button"
                  className="btn-secondary w-full mt-2 text-sm"
                  onClick={() => setWeightHistoryLimit((n) => n + 30)}
                >
                  Показать ещё (осталось {weights.length - weightHistoryLimit})
                </button>
              )}
            </section>
          )}
        </div>
      ) : mode === 'exercises' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-2.5 tabular-nums">
            <div className="card !p-3.5">
              <div className="text-[11px] text-muted leading-snug">За 7 дней</div>
              <div className="text-[24px] font-bold leading-none mt-2">{trainingSummary.workoutsLast7}</div>
              <div className="text-[11px] text-muted mt-1">тренировок</div>
            </div>
            <div className="card !p-3.5">
              <div className="text-[11px] text-muted leading-snug">Объём 7д</div>
              <div className="text-[24px] font-bold leading-none mt-2">{fmtNum(trainingSummary.volumeLast7)}</div>
              <div className="text-[11px] text-muted mt-1">кг поднято</div>
            </div>
            <div className="card !p-3.5">
              <div className="text-[11px] text-muted leading-snug">Серия</div>
              <div className="text-[24px] font-bold leading-none mt-2">{trainingSummary.weekStreak}</div>
              <div className="text-[11px] text-muted mt-1">нед. подряд</div>
            </div>
          </div>

          {usedExercises.length === 0 ? (
            <div className="card text-center py-10 space-y-3">
              <span className="w-12 h-12 rounded-2xl bg-surface-2 border border-border mx-auto flex items-center justify-center text-muted">
                <Dumbbell className="w-5 h-5" />
              </span>
              <p className="text-sm text-muted leading-relaxed max-w-[260px] mx-auto">
                Выполни первую тренировку в разделе «Зал», чтобы здесь появился график рабочих весов.
              </p>
            </div>
          ) : (
            <>
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-muted">Упражнение</span>
                <select
                  className="field"
                  value={selectedExId}
                  onChange={(e) => setSelectedExId(e.target.value)}
                >
                  {usedExercises.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {ex.name}
                    </option>
                  ))}
                </select>
              </label>

              <div className="grid grid-cols-2 gap-3 tabular-nums">
                {exerciseChart.pr && (
                  <div className="card !p-4">
                    <div className="text-xs text-muted">Лучший подход</div>
                    <div className="text-[22px] font-bold text-accent leading-none mt-2">
                      {fmtNum(exerciseChart.pr.weight)}
                      <span className="text-sm font-medium text-muted ml-1">кг</span>
                      <span className="text-muted font-medium mx-1">×</span>
                      {exerciseChart.pr.reps}
                    </div>
                  </div>
                )}
                <div className="card !p-4">
                  <div className="text-xs text-muted">Прогресс веса</div>
                  <div
                    className={`text-[22px] font-bold leading-none mt-2 ${
                      exerciseChart.progressPct != null && exerciseChart.progressPct > 0 ? 'text-ok' : ''
                    }`}
                  >
                    {exerciseChart.progressPct !== null
                      ? `${exerciseChart.progressPct > 0 ? '+' : ''}${exerciseChart.progressPct}%`
                      : '—'}
                  </div>
                </div>
              </div>

              <div className="card !p-4">
                <h2 className="section-title mb-2">Рабочий вес</h2>
                <div className="h-60 -mx-1">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={exerciseChart.points} margin={{ top: 8, right: 8, bottom: 0, left: -22 }}>
                      <defs>
                        <linearGradient id="exerciseAreaFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.32} />
                          <stop offset="100%" stopColor="var(--accent)" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid stroke="rgba(255,255,255,0.055)" vertical={false} />
                      <XAxis dataKey="label" {...axisProps} minTickGap={28} />
                      <YAxis {...axisProps} domain={['auto', 'auto']} width={44} />
                      <Tooltip contentStyle={chartTooltip} cursor={{ stroke: 'var(--border-strong)' }} />
                      <Area
                        type="monotone"
                        dataKey="maxWeight"
                        name="Макс. вес (кг)"
                        stroke="var(--accent)"
                        strokeWidth={2.5}
                        fill="url(#exerciseAreaFill)"
                        dot={{ r: 3, fill: 'var(--accent)', strokeWidth: 0 }}
                        activeDot={{ r: 4.5, fill: 'var(--accent)', stroke: 'var(--bg)', strokeWidth: 2 }}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {exerciseChart.weeklyVolume.length > 0 && (
                <div className="card !p-4">
                  <h2 className="section-title mb-2">Объём по неделям, кг</h2>
                  <div className="h-44 -mx-1">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={exerciseChart.weeklyVolume}
                        margin={{ top: 8, right: 8, bottom: 0, left: -22 }}
                      >
                        <CartesianGrid stroke="rgba(255,255,255,0.055)" vertical={false} />
                        <XAxis dataKey="label" {...axisProps} minTickGap={20} />
                        <YAxis {...axisProps} width={44} />
                        <Tooltip contentStyle={chartTooltip} cursor={{ fill: 'rgba(255,255,255,0.04)' }} />
                        <Bar
                          dataKey="volume"
                          name="Объём (кг)"
                          fill="var(--accent)"
                          radius={[6, 6, 2, 2]}
                          maxBarSize={20}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      ) : mode === 'nutrition' ? (
        <div className="space-y-4">
          {foodLogs.length === 0 ? (
            <div className="card text-center py-10 space-y-3">
              <span className="w-12 h-12 rounded-2xl bg-surface-2 border border-border mx-auto flex items-center justify-center text-muted">
                <Utensils className="w-5 h-5" />
              </span>
              <p className="text-sm text-muted leading-relaxed max-w-[260px] mx-auto">
                Записывай еду на экране «Еда» — здесь появится график калорий за 14 дней и средние за
                неделю.
              </p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-2.5 tabular-nums">
                <div className="card !p-3.5">
                  <div className="text-[11px] text-muted leading-snug">Среднее за 7д</div>
                  <div className="text-[24px] font-bold leading-none mt-2">
                    {nutritionSummary.avgKcal !== null ? nutritionSummary.avgKcal : '—'}
                  </div>
                  <div className="text-[11px] text-muted mt-1">ккал</div>
                </div>
                <div className="card !p-3.5">
                  <div className="text-[11px] text-muted leading-snug">Белки за 7д</div>
                  <div className="text-[24px] font-bold leading-none mt-2">
                    {nutritionSummary.avgProtein !== null
                      ? `${nutritionSummary.avgProtein}`
                      : '—'}
                  </div>
                  <div className="text-[11px] text-muted mt-1">грамм в среднем</div>
                </div>
                <div className="card !p-3.5">
                  <div className="text-[11px] text-muted leading-snug">В цели</div>
                  <div className="text-[24px] font-bold leading-none mt-2">
                    {nutritionSummary.daysOnTarget}/{nutritionSummary.daysLogged}
                  </div>
                  <div className="text-[11px] text-muted mt-1">дней</div>
                </div>
              </div>

              <div className="card !p-4">
                <h2 className="section-title mb-2">Калории за 14 дней</h2>
                <div className="h-60 -mx-1">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={nutritionDays} margin={{ top: 8, right: 8, bottom: 0, left: -22 }}>
                      <CartesianGrid stroke="rgba(255,255,255,0.055)" vertical={false} />
                      <XAxis dataKey="label" {...axisProps} minTickGap={20} />
                      <YAxis {...axisProps} width={44} />
                      <ReferenceLine y={kcalGoal} stroke="var(--accent)" strokeDasharray="4 4" />
                      <Tooltip contentStyle={chartTooltip} cursor={{ fill: 'rgba(255,255,255,0.04)' }} />
                      <Bar
                        dataKey="kcal"
                        name="Калории"
                        fill="var(--accent)"
                        radius={[6, 6, 2, 2]}
                        maxBarSize={16}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <p className="text-[11px] text-muted mt-2 leading-relaxed">
                  Пунктир на графике — цель {kcalGoal} ккал. «В цели» считаются дни в коридоре 85–110% от нормы.
                </p>
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <section className="card space-y-3">
            <h2 className="section-title">Записать замеры (см)</h2>
            <input
              type="date"
              className="field"
              value={measDate}
              max={todayISO()}
              onChange={(e) => setMeasDate(e.target.value || todayISO())}
              aria-label="Дата замеров"
            />
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-muted">
                Талия
                <input className="field tabular-nums mt-1" inputMode="decimal" placeholder="см" value={measWaist} onChange={(e) => setMeasWaist(e.target.value)} />
              </label>
              <label className="text-xs text-muted">
                Грудь
                <input className="field tabular-nums mt-1" inputMode="decimal" placeholder="см" value={measChest} onChange={(e) => setMeasChest(e.target.value)} />
              </label>
              <label className="text-xs text-muted">
                Бёдра
                <input className="field tabular-nums mt-1" inputMode="decimal" placeholder="см" value={measHips} onChange={(e) => setMeasHips(e.target.value)} />
              </label>
              <label className="text-xs text-muted">
                Рука
                <input className="field tabular-nums mt-1" inputMode="decimal" placeholder="см" value={measArm} onChange={(e) => setMeasArm(e.target.value)} />
              </label>
            </div>
            <label className="text-xs text-muted block">
              Бедро
              <input className="field tabular-nums mt-1" inputMode="decimal" placeholder="см" value={measThigh} onChange={(e) => setMeasThigh(e.target.value)} />
            </label>
            <button
              type="button"
              className="btn-primary w-full"
              disabled={savingMeas}
              onClick={() => void saveMeasurement()}
            >
              {savingMeas ? 'Сохраняю...' : 'Сохранить замеры'}
            </button>
          </section>

          {measurements.length > 0 && (
            <>
              <div className="flex gap-1.5 overflow-x-auto no-scrollbar -mx-4 px-4">
                {MEASUREMENT_KEYS.map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setMeasField(key)}
                    className={`chip ${measField === key ? 'chip-active' : ''}`}
                  >
                    {MEASUREMENT_LABELS[key]}
                  </button>
                ))}
              </div>

              <div className="card !p-4">
                <h2 className="section-title mb-2">{MEASUREMENT_LABELS[measField]}, см</h2>
                {measurementPoints.length === 0 ? (
                  <p className="text-sm text-muted py-6 text-center">Нет записей для этого замера.</p>
                ) : (
                  <div className="h-52 -mx-1">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={measurementPoints} margin={{ top: 8, right: 8, bottom: 0, left: -22 }}>
                        <defs>
                          <linearGradient id="measAreaFill" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.3} />
                            <stop offset="100%" stopColor="var(--accent)" stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid stroke="rgba(255,255,255,0.055)" vertical={false} />
                        <XAxis dataKey="label" {...axisProps} minTickGap={24} />
                        <YAxis {...axisProps} domain={['auto', 'auto']} width={44} />
                        <Tooltip contentStyle={chartTooltip} cursor={{ stroke: 'var(--border-strong)' }} />
                        <Area
                          type="monotone"
                          dataKey="value"
                          name={MEASUREMENT_LABELS[measField]}
                          stroke="var(--accent)"
                          strokeWidth={2.5}
                          fill="url(#measAreaFill)"
                          dot={{ r: 3, fill: 'var(--accent)', strokeWidth: 0 }}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              <section className="card space-y-1">
                <h2 className="section-title mb-2">История замеров</h2>
                <div className="divide-y divide-border max-h-72 overflow-y-auto -mx-1 px-1">
                  {[...measurements].reverse().map((m) => (
                    <div key={m.id} className="py-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs text-muted">{formatShortDate(m.log_date)}</div>
                        <div className="text-xs text-text-soft tabular-nums mt-0.5 leading-relaxed">
                          {MEASUREMENT_KEYS.filter((k) => m[k] != null)
                            .map((k) => `${MEASUREMENT_LABELS[k]} ${fmtNum(Number(m[k]))}`)
                            .join(' · ')}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void deleteMeasurement(m.id)}
                        className="w-11 h-11 rounded-xl text-muted flex items-center justify-center shrink-0"
                        aria-label="Удалить замер"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            </>
          )}
        </div>
      )}
    </div>
  );
}
