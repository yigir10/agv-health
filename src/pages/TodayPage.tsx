import { CalendarDays, Check, ChevronRight, Droplets, Dumbbell, Play, Plus, Scale, Settings } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { SyncBanner } from '../components/SyncBanner';
import { useApp } from '../context/AppContext';
import { addDaysISO, computeWeightTrend, formatRuDate, getWeekdayISO, todayISO, WEEKDAY_LABELS, WEEKDAY_SHORT } from '../lib/dates';
import { fmtNum, parseNum, round1 } from '../lib/numbers';
import { cachedFetch, readCache, saveCache } from '../lib/offlineCache';
import {
  enqueueWeight,
  getQueuedFoods,
  getQueuedWeight,
  getQueuedWeights,
  getQueuedWorkouts,
  loadActiveDraft,
  removeQueuedWeight,
} from '../lib/offlineQueue';
import { supabase } from '../lib/supabase';
import type { AppTab, FoodLog, WaterLog, WeightLog } from '../types/database';

interface TodayPageProps {
  onNavigate: (tab: AppTab) => void;
  onOpenSettings: () => void;
  onAddFood: () => void;
}

export function TodayPage({ onNavigate, onOpenSettings, onAddFood }: TodayPageProps) {
  const { user, profile, showToast, refreshProfile, dataVersion, syncNow } = useApp();
  const [today, setToday] = useState(() => todayISO());
  const [weightDate, setWeightDate] = useState(() => todayISO());
  const [activeDraftName, setActiveDraftName] = useState<string | null>(
    () => loadActiveDraft(user?.id)?.name ?? null,
  );

  useEffect(() => {
    const refreshLocal = () => {
      const next = todayISO();
      setToday((prev) => {
        if (prev !== next) {
          setWeightDate((wd) => (wd === prev ? next : wd));
          return next;
        }
        return prev;
      });
      setActiveDraftName(loadActiveDraft(user?.id)?.name ?? null);
    };
    const id = window.setInterval(refreshLocal, 60_000);
    document.addEventListener('visibilitychange', refreshLocal);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', refreshLocal);
    };
  }, [user?.id]);

  const [todayWeight, setTodayWeight] = useState<number | null>(null);
  const [weightInput, setWeightInput] = useState('');
  const [savingWeight, setSavingWeight] = useState(false);

  const [foodTotals, setFoodTotals] = useState({ kcal: 0, protein: 0, fat: 0, carbs: 0 });
  const [workoutDoneToday, setWorkoutDoneToday] = useState(false);
  const [plannedName, setPlannedName] = useState<string | null>(null);
  const [weekDelta, setWeekDelta] = useState<number | null>(null);
  const [weekDoneDays, setWeekDoneDays] = useState<Set<number>>(() => new Set());
  const [weekPlanDays, setWeekPlanDays] = useState<Set<number>>(() => new Set());
  const [showWeightDate, setShowWeightDate] = useState(false);
  const [waterLogs, setWaterLogs] = useState<WaterLog[]>([]);
  const [savingWater, setSavingWater] = useState(false);

  const weekStart = addDaysISO(today, -(getWeekdayISO(today) - 1));
  const loadData = useCallback(async () => {
    if (!user) return;
    setActiveDraftName(loadActiveDraft(user.id)?.name ?? null);
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const startOfDayIso = startOfDay.toISOString();
    const weekEnd = addDaysISO(weekStart, 7);
    const weekStartIso = new Date(`${weekStart}T00:00:00`).toISOString();
    const weekEndIso = new Date(`${weekEnd}T00:00:00`).toISOString();

    const [foodRes, workoutRes, weightHistRes, weekWorkoutsRes, scheduleRes, waterRes] = await Promise.all([
      cachedFetch<Array<Pick<FoodLog, 'id' | 'kcal' | 'protein' | 'fat' | 'carbs'>>>(
        user.id,
        `today_food_${today}`,
        () =>
          supabase
            .from('food_logs')
            .select('id, kcal, protein, fat, carbs')
            .eq('user_id', user.id)
            .eq('log_date', today),
      ),
      cachedFetch<Array<{ id: string }>>(user.id, `today_workouts_${today}`, () =>
        supabase
          .from('workouts')
          .select('id')
          .eq('user_id', user.id)
          .gte('finished_at', startOfDayIso)
          .limit(1),
      ),
      cachedFetch<WeightLog[]>(user.id, 'weights_recent', () =>
        supabase
          .from('weight_logs')
          .select('log_date, weight_kg')
          .eq('user_id', user.id)
          .order('log_date', { ascending: false })
          .limit(30),
      ),
      cachedFetch<Array<{ finished_at: string }>>(user.id, `week_workouts_${weekStart}`, () =>
        supabase
          .from('workouts')
          .select('finished_at')
          .eq('user_id', user.id)
          .gte('finished_at', weekStartIso)
          .lt('finished_at', weekEndIso)
          .limit(100),
      ),
      cachedFetch<Array<{ weekday: number; template_id: string | null }>>(
        user.id,
        'week_schedule',
        () =>
          supabase
            .from('workout_schedule')
            .select('weekday, template_id')
            .eq('user_id', user.id),
      ),
      cachedFetch<WaterLog[]>(user.id, `today_water_${today}`, () =>
        supabase
          .from('water_logs')
          .select('*')
          .eq('user_id', user.id)
          .eq('log_date', today)
          .order('created_at', { ascending: true }),
      ),
    ]);

    if (waterRes.data) setWaterLogs(waterRes.data);

    const queuedFoods = getQueuedFoods(user.id, today);
    const queuedFoodIds = new Set(queuedFoods.map((f) => f.id));
    const rows = [
      ...(foodRes.data ?? []).filter((r) => !queuedFoodIds.has(r.id)),
      ...queuedFoods,
    ] as Array<Pick<FoodLog, 'kcal' | 'protein' | 'fat' | 'carbs'>>;
    const sums = rows.reduce(
      (acc, r) => ({
        kcal: acc.kcal + Number(r.kcal),
        protein: acc.protein + Number(r.protein),
        fat: acc.fat + Number(r.fat),
        carbs: acc.carbs + Number(r.carbs),
      }),
      { kcal: 0, protein: 0, fat: 0, carbs: 0 },
    );
    setFoodTotals(sums);

    const queuedWorkoutsToday = getQueuedWorkouts(user.id).some(
      (w) => w.finished_at >= startOfDayIso,
    );
    setWorkoutDoneToday((workoutRes.data?.length ?? 0) > 0 || queuedWorkoutsToday);

    const queuedWeights = getQueuedWeights(user.id);
    const queuedDates = new Set(queuedWeights.map((w) => w.log_date));
    const mergedWeights: WeightLog[] = [
      ...((weightHistRes.data ?? []) as WeightLog[]).filter((w) => !queuedDates.has(w.log_date)),
      ...queuedWeights.map((w) => ({
        id: `queued-${w.log_date}`,
        user_id: w.user_id,
        log_date: w.log_date,
        weight_kg: w.weight_kg,
        created_at: '',
      })),
    ];
    const trend = computeWeightTrend(mergedWeights);
    if (trend.length >= 2) {
      const last = trend[trend.length - 1];
      const cutoff = addDaysISO(last.log_date, -7);
      const older = [...trend].reverse().find((p) => p.log_date <= cutoff) ?? trend[0];
      setWeekDelta(Math.round((last.trend - older.trend) * 10) / 10);
    } else {
      setWeekDelta(null);
    }

    const localDate = (ts: string): string => {
      const d = new Date(ts);
      if (Number.isNaN(d.getTime())) return ts.slice(0, 10);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    };
    const doneDays = new Set<number>();
    const finishedList = [
      ...(weekWorkoutsRes.data ?? []).map((w) => w.finished_at),
      ...getQueuedWorkouts(user.id).map((w) => w.finished_at),
    ];
    for (const ts of finishedList) {
      const day = localDate(ts);
      if (day >= weekStart && day < weekEnd) doneDays.add(getWeekdayISO(day));
    }
    setWeekDoneDays(doneDays);
    setWeekPlanDays(
      new Set(
        (scheduleRes.data ?? [])
          .filter((s) => Boolean(s.template_id))
          .map((s) => Number(s.weekday)),
      ),
    );

    const planRes = await cachedFetch<{ template_id: string } | null>(
      user.id,
      `today_plan_${today}`,
      () =>
        supabase
          .from('workout_schedule')
          .select('template_id')
          .eq('user_id', user.id)
          .eq('weekday', getWeekdayISO(today))
          .maybeSingle(),
      { cacheNull: true },
    );
    const planTemplateId = planRes.data?.template_id ?? null;
    if (planTemplateId) {
      const tplRes = await cachedFetch<{ name: string } | null>(
        user.id,
        `template_name_${planTemplateId}`,
        () =>
          supabase
            .from('workout_templates')
            .select('name')
            .eq('id', planTemplateId)
            .maybeSingle(),
      );
      setPlannedName(tplRes.data?.name ?? null);
    } else {
      setPlannedName(null);
    }
  }, [user, today, weekStart]);

  useEffect(() => {
    void loadData();
  }, [loadData, dataVersion]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const run = async () => {
      const queued = getQueuedWeight(user.id, weightDate);
      if (queued) {
        if (cancelled) return;
        setTodayWeight(queued.weight_kg);
        setWeightInput(String(queued.weight_kg));
        return;
      }
      const res = await cachedFetch<{ weight_kg: number } | null>(
        user.id,
        `weight_day_${weightDate}`,
        () =>
          supabase
            .from('weight_logs')
            .select('weight_kg')
            .eq('user_id', user.id)
            .eq('log_date', weightDate)
            .maybeSingle(),
        { cacheNull: true },
      );
      if (cancelled) return;
      if (res.data) {
        const w = Number(res.data.weight_kg);
        setTodayWeight(w);
        setWeightInput(String(w));
      } else {
        setTodayWeight(null);
        setWeightInput('');
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [user, weightDate, dataVersion]);

  const saveWeight = async () => {
    if (!user) return;
    const val = round1(parseNum(weightInput));
    if (val < 20 || val > 350) {
      showToast('Введи корректный вес в кг', 'info');
      return;
    }
    if (!weightDate) {
      showToast('Выбери дату', 'info');
      return;
    }
    setSavingWeight(true);
    setTodayWeight(val);

    const cacheSavedWeight = () => {
      saveCache(user.id, `weight_day_${weightDate}`, { weight_kg: val });
      const existing = readCache<WeightLog[]>(user.id, 'weights_recent') ?? [];
      const nextRecent: WeightLog[] = [
        {
          id: `local-${weightDate}`,
          user_id: user.id,
          log_date: weightDate,
          weight_kg: val,
          created_at: new Date().toISOString(),
        },
        ...existing.filter((w) => w.log_date !== weightDate),
      ]
        .sort((a, b) => b.log_date.localeCompare(a.log_date))
        .slice(0, 30);
      saveCache(user.id, 'weights_recent', nextRecent);
    };

    if (!navigator.onLine) {
      removeQueuedWeight(user.id, weightDate);
      enqueueWeight({ user_id: user.id, log_date: weightDate, weight_kg: val });
      cacheSavedWeight();
      setSavingWeight(false);
      showToast('Нет сети — вес сохранён в очередь', 'info');
      void loadData();
      void syncNow();
      return;
    }

    const { error } = await supabase
      .from('weight_logs')
      .upsert(
        { user_id: user.id, log_date: weightDate, weight_kg: val },
        { onConflict: 'user_id,log_date' },
      );

    setSavingWeight(false);
    if (error) {
      removeQueuedWeight(user.id, weightDate);
      enqueueWeight({ user_id: user.id, log_date: weightDate, weight_kg: val });
      cacheSavedWeight();
      showToast('Сохранено локально, отправим позже', 'info');
      void loadData();
      void syncNow();
    } else {
      cacheSavedWeight();
      await refreshProfile();
      void loadData();
      showToast('Вес сохранён', 'ok');
    }
  };

  const addWater = async (amountMl: number) => {
    if (!user || savingWater) return;
    if (!navigator.onLine) {
      showToast('Для записи воды нужен интернет', 'info');
      return;
    }
    setSavingWater(true);
    try {
      const { data, error } = await supabase
        .from('water_logs')
        .insert({ user_id: user.id, log_date: today, amount_ml: amountMl })
        .select('*')
        .single();
      if (error || !data) {
        showToast('Не удалось записать воду', 'error');
        return;
      }
      setWaterLogs((prev) => {
        const next = [...prev, data as WaterLog];
        saveCache(user.id, `today_water_${today}`, next);
        return next;
      });
    } finally {
      setSavingWater(false);
    }
  };

  const undoLastWater = async () => {
    if (!user || savingWater || waterLogs.length === 0) return;
    if (!navigator.onLine) {
      showToast('Для отмены записи воды нужен интернет', 'info');
      return;
    }
    const last = waterLogs[waterLogs.length - 1];
    setSavingWater(true);
    try {
      const { error } = await supabase
        .from('water_logs')
        .delete()
        .eq('id', last.id)
        .eq('user_id', user.id);
      if (error) {
        showToast('Не удалось удалить запись воды', 'error');
        return;
      }
      setWaterLogs((prev) => {
        const next = prev.filter((x) => x.id !== last.id);
        saveCache(user.id, `today_water_${today}`, next);
        return next;
      });
    } finally {
      setSavingWater(false);
    }
  };

  const waterTotal = waterLogs.reduce((s, r) => s + Number(r.amount_ml), 0);
  const waterGoal = profile?.water_goal_ml ?? 2000;
  const waterPct = waterGoal > 0 ? Math.min(100, Math.round((waterTotal / waterGoal) * 100)) : 0;

  const kcalGoal = profile?.kcal_goal ?? 2200;
  const pGoal = profile?.protein_goal ?? 150;
  const fGoal = profile?.fat_goal ?? 70;
  const cGoal = profile?.carbs_goal ?? 240;
  const kcalLeft = Math.round(kcalGoal - foodTotals.kcal);
  const kcalPct = Math.min(100, Math.round((foodTotals.kcal / Math.max(1, kcalGoal)) * 100));

  const trendTone = (delta: number): string => {
    if (Math.abs(delta) <= 0.05) return 'text-muted';
    const goal = profile?.goal ?? null;
    if (goal === 'lose') return delta < 0 ? 'text-ok' : 'text-danger';
    if (goal === 'gain') return delta > 0 ? 'text-ok' : 'text-danger';
    return 'text-accent';
  };

  const fullDate = new Date(`${today}T12:00:00`).toLocaleDateString('ru-RU', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
  const macros = [
    { label: 'Белки', val: foodTotals.protein, goal: pGoal, color: 'var(--protein)', bar: 'bg-protein' },
    { label: 'Жиры', val: foodTotals.fat, goal: fGoal, color: 'var(--fat)', bar: 'bg-fat' },
    { label: 'Углеводы', val: foodTotals.carbs, goal: cGoal, color: 'var(--carbs)', bar: 'bg-carbs' },
  ];

  return (
    <div className="max-w-lg mx-auto px-4 pt-4 pb-nav-safe pt-safe space-y-4 page-enter">
      <header className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted first-letter:uppercase">
            {fullDate}
          </p>
          <h1 className="text-[30px] font-bold leading-tight mt-1">{formatRuDate(today)}</h1>
        </div>
        <button type="button" onClick={onOpenSettings} className="icon-btn" aria-label="Настройки">
          <Settings className="w-5 h-5" />
        </button>
      </header>

      <SyncBanner />

      {profile && !profile.display_name && !profile.height_cm && !profile.goal && (
        <section className="card !p-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold">Заполни профиль и цели</p>
            <p className="text-xs text-muted mt-0.5 leading-snug">
              Так Коч и графики точнее подстроятся под тебя.
            </p>
          </div>
          <button
            type="button"
            className="btn-secondary shrink-0 px-3 text-xs"
            onClick={onOpenSettings}
          >
            Открыть
          </button>
        </section>
      )}

      {/* Питание — главный прибор дня */}
      <section className="card space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="section-title">Питание</h2>
          <button
            type="button"
            onClick={() => onNavigate('food')}
            className="-mr-1 -mt-1 min-h-[44px] px-2 inline-flex items-center gap-0.5 text-[13px] font-semibold text-accent"
          >
            Дневник
            <ChevronRight className="w-4 h-4" strokeWidth={2.4} />
          </button>
        </div>

        <div className="flex flex-col items-center -mt-1">
          <div className="relative w-[180px] h-[180px]" role="img" aria-label={`Съедено ${Math.round(foodTotals.kcal)} из ${kcalGoal} ккал`}>
            <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90" aria-hidden="true">
              <circle cx="60" cy="60" r="52" fill="none" stroke="var(--surface-3)" strokeWidth="9" />
              <circle
                cx="60"
                cy="60"
                r="52"
                fill="none"
                stroke={kcalLeft < 0 ? 'var(--danger)' : 'var(--accent)'}
                strokeWidth="9"
                strokeLinecap="round"
                pathLength={100}
                strokeDasharray={`${kcalPct} ${100 - kcalPct}`}
                style={{
                  transition: 'stroke-dasharray 0.6s cubic-bezier(0.22, 1, 0.36, 1)',
                }}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                {kcalLeft >= 0 ? 'Осталось' : 'Сверх плана'}
              </span>
              <span
                className={`text-[42px] font-bold leading-none tabular-nums mt-1 ${
                  kcalLeft < 0 ? 'text-danger' : 'text-text'
                }`}
              >
                {Math.abs(kcalLeft)}
              </span>
              <span className="text-xs text-muted mt-1">ккал</span>
            </div>
          </div>
          <p className="mt-3 text-[13px] text-muted tabular-nums">
            Съедено{' '}
            <span className="font-semibold text-text">{Math.round(foodTotals.kcal)}</span> из{' '}
            {kcalGoal} ккал · {kcalPct}%
          </p>
        </div>

        <div className="grid grid-cols-3 gap-2 tabular-nums">
          {macros.map((m) => {
            const pct = Math.min(100, Math.round((m.val / Math.max(1, m.goal)) * 100));
            const left = Math.round(m.goal - m.val);
            return (
              <div
                key={m.label}
                className="rounded-2xl bg-surface-2 border border-border px-2.5 py-2.5 space-y-2 min-w-0"
              >
                <div className="flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: m.color }} />
                  <span className="text-[11px] font-medium text-muted truncate">{m.label}</span>
                </div>
                <div className="flex items-baseline gap-1 min-w-0 whitespace-nowrap">
                  <span className="text-[18px] font-bold leading-none">
                    {m.val >= 100 ? Math.round(m.val) : fmtNum(m.val)}
                  </span>
                  <span className="text-[10px] font-medium text-faint">/ {m.goal} г</span>
                </div>
                <div className="h-1.5 rounded-full bg-surface-3 overflow-hidden">
                  <div className={`bar-fill h-full ${m.bar}`} style={{ width: `${pct}%` }} />
                </div>
                <div className={`text-[10px] leading-none ${left < 0 ? 'text-danger' : 'text-faint'}`}>
                  {left >= 0 ? `ещё ${left} г` : `+${Math.abs(left)} г`}
                </div>
              </div>
            );
          })}
        </div>

        <button type="button" className="btn-primary w-full" onClick={onAddFood}>
          <Plus className="w-[18px] h-[18px]" strokeWidth={2.4} />
          Добавить еду
        </button>
      </section>

      {/* Вес тела */}
      <section className="card space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-accent-soft flex items-center justify-center text-accent">
              <Scale className="w-[18px] h-[18px]" strokeWidth={2.2} />
            </span>
            <span className="text-[15px] font-semibold">Вес тела</span>
          </div>
          {todayWeight !== null && (
            <span className="text-[22px] font-bold tabular-nums leading-none">
              {fmtNum(todayWeight)}
              <span className="text-xs font-medium text-muted ml-1">кг</span>
            </span>
          )}
        </div>

        {(weekDelta !== null || (showWeightDate || weightDate !== today)) && (
          <div className="flex flex-wrap items-center gap-2">
            {weekDelta !== null && (
              <span className="pill bg-surface-2 border border-border text-muted">
                Тренд за неделю
                <span className={`font-semibold ${trendTone(weekDelta)}`}>
                  {weekDelta < -0.05 ? '↓' : weekDelta > 0.05 ? '↑' : '→'}{' '}
                  {fmtNum(Math.abs(weekDelta))} кг
                </span>
              </span>
            )}
          </div>
        )}

        {(showWeightDate || weightDate !== today) && (
          <div className="flex items-center gap-2">
            <input
              type="date"
              className="field flex-1 min-w-0"
              value={weightDate}
              max={today}
              onChange={(e) => setWeightDate(e.target.value || today)}
              aria-label="Дата веса"
            />
            {weightDate !== today && (
              <button
                type="button"
                className="btn-secondary shrink-0 px-3"
                onClick={() => {
                  setWeightDate(today);
                  setShowWeightDate(false);
                }}
              >
                Сегодня
              </button>
            )}
          </div>
        )}

        <div className="flex gap-2">
          <input
            className="field flex-1 min-w-0 tabular-nums"
            inputMode="decimal"
            placeholder="Например, 78.4"
            value={weightInput}
            onChange={(e) => setWeightInput(e.target.value)}
            aria-label="Вес за выбранную дату"
          />
          <button
            type="button"
            className="btn-secondary shrink-0 px-4"
            disabled={savingWeight || !weightInput.trim()}
            onClick={() => void saveWeight()}
          >
            {savingWeight ? '...' : 'Сохранить'}
          </button>
        </div>
        {weightDate === today && (
          <button
            type="button"
            onClick={() => setShowWeightDate((v) => !v)}
            className="min-h-[44px] -mb-2 flex items-center gap-1.5 text-xs font-medium text-muted"
          >
            <CalendarDays className="w-4 h-4" />
            {showWeightDate ? 'Скрыть выбор даты' : 'Записать вес за другую дату'}
          </button>
        )}
      </section>

      {/* Вода */}
      <section className="card space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-accent-soft flex items-center justify-center text-accent">
              <Droplets className="w-[18px] h-[18px]" strokeWidth={2.2} />
            </span>
            <span className="text-[15px] font-semibold">Вода</span>
          </div>
          <span className="text-[17px] font-bold tabular-nums leading-none">
            {waterTotal}
            {waterGoal > 0 && (
              <span className="text-xs font-medium text-muted ml-1">/ {waterGoal} мл</span>
            )}
            {waterGoal === 0 && <span className="text-xs font-medium text-muted ml-1">мл</span>}
          </span>
        </div>
        {waterGoal > 0 && (
          <div className="h-1.5 rounded-full bg-surface-3 overflow-hidden">
            <div className="bar-fill h-full bg-protein" style={{ width: `${waterPct}%` }} />
          </div>
        )}
        <div className="flex gap-2">
          <button
            type="button"
            disabled={savingWater}
            className="btn-secondary flex-1 text-sm tabular-nums"
            onClick={() => void addWater(250)}
          >
            +250 мл
          </button>
          <button
            type="button"
            disabled={savingWater}
            className="btn-secondary flex-1 text-sm tabular-nums"
            onClick={() => void addWater(500)}
          >
            +500 мл
          </button>
          <button
            type="button"
            disabled={savingWater || waterLogs.length === 0}
            className="btn-ghost shrink-0 px-3 text-xs"
            onClick={() => void undoLastWater()}
            aria-label="Убрать последнюю запись воды"
          >
            Отмена
          </button>
        </div>
      </section>

      {/* Тренировка */}
      <section className="card space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-accent-soft flex items-center justify-center text-accent">
              <Dumbbell className="w-[18px] h-[18px]" strokeWidth={2.2} />
            </span>
            <span className="text-[15px] font-semibold">Тренировка</span>
          </div>
          {activeDraftName ? (
            <span className="pill bg-accent-soft text-accent">
              <Play className="w-3 h-3 fill-current" /> Идёт
            </span>
          ) : (
            workoutDoneToday && (
              <span className="pill" style={{ background: 'rgba(61, 220, 132, 0.12)', color: 'var(--ok)' }}>
                <Check className="w-3 h-3" strokeWidth={3} /> Выполнена
              </span>
            )
          )}
        </div>

        <div className="grid grid-cols-7 gap-1.5">
          {[1, 2, 3, 4, 5, 6, 7].map((wd) => {
            const dayIso = addDaysISO(weekStart, wd - 1);
            const isToday = dayIso === today;
            const done = weekDoneDays.has(wd);
            const planned = weekPlanDays.has(wd);
            return (
              <div
                key={wd}
                className={`rounded-xl border py-2 flex flex-col items-center gap-1.5 ${
                  isToday ? 'border-accent' : 'border-border'
                } ${done ? 'bg-accent-soft' : 'bg-surface-2'}`}
                aria-label={`${WEEKDAY_LABELS[wd]}: ${
                  done ? 'тренировка выполнена' : planned ? 'тренировка по плану' : 'без тренировки'
                }`}
              >
                <span
                  className={`text-[10px] leading-none ${
                    isToday ? 'text-accent font-semibold' : 'text-muted'
                  }`}
                >
                  {WEEKDAY_SHORT[wd]}
                </span>
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    done ? 'bg-accent' : planned ? 'bg-muted' : 'bg-transparent'
                  }`}
                />
              </div>
            );
          })}
        </div>

        {activeDraftName ? (
          <p className="text-sm text-muted">
            Активная тренировка: <span className="text-accent font-medium">{activeDraftName}</span>
          </p>
        ) : (
          plannedName && (
            <p className="text-sm text-muted">
              По плану на {WEEKDAY_LABELS[getWeekdayISO(today)].toLowerCase()}:{' '}
              <span className="text-text font-semibold">{plannedName}</span>
            </p>
          )
        )}

        <button type="button" className="btn-primary w-full" onClick={() => onNavigate('gym')}>
          {activeDraftName
            ? 'Продолжить тренировку'
            : workoutDoneToday
              ? 'Открыть зал'
              : 'Начать тренировку'}
        </button>
      </section>
    </div>
  );
}
