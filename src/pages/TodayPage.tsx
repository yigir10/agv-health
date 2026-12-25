import { CalendarDays, Check, Dumbbell, Play, Plus, Scale, Settings } from 'lucide-react';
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
import type { AppTab, FoodLog, WeightLog } from '../types/database';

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
      setToday((prev) => (prev === next ? prev : next));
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

    const [foodRes, workoutRes, weightHistRes, weekWorkoutsRes, scheduleRes] = await Promise.all([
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
    ]);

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
      const res = await cachedFetch<{ weight_kg: number }>(user.id, `weight_day_${weightDate}`, () =>
        supabase
          .from('weight_logs')
          .select('weight_kg')
          .eq('user_id', user.id)
          .eq('log_date', weightDate)
          .maybeSingle(),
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
      void syncNow();
    } else {
      cacheSavedWeight();
      await refreshProfile();
      showToast('Вес сохранён', 'ok');
    }
  };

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

  return (
    <div className="max-w-lg mx-auto px-4 pt-4 pb-nav-safe pt-safe space-y-4 page-enter">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{formatRuDate(today)}</h1>
        <button
          type="button"
          onClick={onOpenSettings}
          className="w-11 h-11 rounded-xl bg-surface border border-border flex items-center justify-center text-muted"
          aria-label="Настройки"
        >
          <Settings className="w-5 h-5" />
        </button>
      </header>

      <SyncBanner />

      {/* Питание */}
      <div className="card space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-xs text-muted mb-1">Питание</p>
            <div className="text-3xl font-bold tabular-nums">
              {Math.round(foodTotals.kcal)}
              <span className="text-base font-normal text-muted"> / {kcalGoal} ккал</span>
            </div>
            <div className="text-xs text-muted mt-1">
              {kcalLeft >= 0 ? 'Осталось' : 'Превышение'}:{' '}
              <span className={`font-semibold ${kcalLeft < 0 ? 'text-danger' : 'text-accent'}`}>
                {Math.abs(kcalLeft)} ккал
              </span>
            </div>
          </div>
          <div className="relative w-16 h-16 shrink-0">
            <svg viewBox="0 0 36 36" className="w-16 h-16 -rotate-90" aria-hidden="true">
              <circle cx="18" cy="18" r="15.5" fill="none" stroke="var(--surface-2)" strokeWidth="4" />
              <circle
                cx="18"
                cy="18"
                r="15.5"
                fill="none"
                stroke={kcalLeft < 0 ? 'var(--danger)' : 'var(--accent)'}
                strokeWidth="4"
                strokeLinecap="round"
                pathLength={100}
                strokeDasharray={`${kcalPct} ${100 - kcalPct}`}
                style={{ transition: 'stroke-dasharray 0.55s cubic-bezier(0.22, 1, 0.36, 1)' }}
              />
            </svg>
            <span className="absolute inset-0 flex items-center justify-center text-xs font-semibold tabular-nums">
              {kcalPct}%
            </span>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3 tabular-nums">
          {[
            { label: 'Белки', val: foodTotals.protein, goal: pGoal, color: 'bg-protein' },
            { label: 'Жиры', val: foodTotals.fat, goal: fGoal, color: 'bg-fat' },
            { label: 'Углеводы', val: foodTotals.carbs, goal: cGoal, color: 'bg-carbs' },
          ].map((m) => {
            const pct = Math.min(100, Math.round((m.val / Math.max(1, m.goal)) * 100));
            const left = Math.round(m.goal - m.val);
            return (
              <div key={m.label} className="space-y-1.5">
                <div className="flex justify-between text-[11px]">
                  <span className="text-muted">{m.label}</span>
                  <span>
                    {fmtNum(m.val)}/{m.goal}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-surface-2 overflow-hidden">
                  <div className={`bar-fill h-full ${m.color}`} style={{ width: `${pct}%` }} />
                </div>
                <div className={`text-[10px] leading-tight ${left < 0 ? 'text-danger' : 'text-muted'}`}>
                  {left >= 0 ? `ещё ${left} г` : `перебор ${Math.abs(left)} г`}
                </div>
              </div>
            );
          })}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            className="btn-primary min-h-[44px] text-sm"
            onClick={onAddFood}
          >
            <Plus className="w-4 h-4" />
            Добавить еду
          </button>
          <button
            type="button"
            className="btn-secondary min-h-[44px] text-sm"
            onClick={() => onNavigate('food')}
          >
            Дневник еды
          </button>
        </div>
      </div>

      {/* Вес тела */}
      <div className="card space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-medium">
            <Scale className="w-4 h-4 text-accent" />
            <span>Вес тела</span>
          </div>
          {todayWeight !== null && (
            <span className="text-lg font-bold tabular-nums">{fmtNum(todayWeight)} кг</span>
          )}
        </div>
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
                className="shrink-0 min-h-[44px] px-3 text-xs font-medium text-accent"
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
        {weekDelta !== null && (
          <p className="text-xs text-muted">
            Тренд за неделю:{' '}
            <span className={`font-medium tabular-nums ${trendTone(weekDelta)}`}>
              {weekDelta < -0.05 ? '↓' : weekDelta > 0.05 ? '↑' : '→'} {fmtNum(Math.abs(weekDelta))} кг
            </span>
          </p>
        )}
        <div className="flex gap-2">
          <input
            className="field tabular-nums"
            inputMode="decimal"
            placeholder="Например, 78.4"
            value={weightInput}
            onChange={(e) => setWeightInput(e.target.value)}
            aria-label="Вес за выбранную дату"
          />
          <button
            type="button"
            className="btn-primary shrink-0 px-5"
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
            className="min-h-[44px] flex items-center gap-1.5 text-xs font-medium text-muted"
          >
            <CalendarDays className="w-4 h-4" />
            {showWeightDate ? 'Скрыть выбор даты' : 'Записать вес за другую дату'}
          </button>
        )}
      </div>

      {/* Тренировка */}
      <div className="card space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-medium">
            <Dumbbell className="w-4 h-4 text-accent" />
            <span>Тренировка</span>
          </div>
          {activeDraftName ? (
            <span className="flex items-center gap-1 text-xs font-medium text-accent">
              <Play className="w-4 h-4" /> Идёт тренировка
            </span>
          ) : (
            workoutDoneToday && (
              <span className="flex items-center gap-1 text-xs font-medium text-ok">
                <Check className="w-4 h-4" /> Выполнена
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
                className={`rounded-lg border py-1.5 flex flex-col items-center gap-1 ${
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
        {!activeDraftName && plannedName && (
          <p className="text-sm text-muted">
            По плану на {WEEKDAY_LABELS[getWeekdayISO(today)].toLowerCase()}:{' '}
            <span className="text-accent font-medium">{plannedName}</span>
          </p>
        )}
        {activeDraftName && (
          <p className="text-sm text-muted">
            Активная тренировка: <span className="text-accent font-medium">{activeDraftName}</span>
          </p>
        )}
        <button
          type="button"
          className="btn-primary w-full"
          onClick={() => onNavigate('gym')}
        >
          {activeDraftName
            ? 'Продолжить тренировку'
            : workoutDoneToday
              ? 'Открыть зал'
              : 'Начать тренировку'}
        </button>
      </div>
    </div>
  );
}
