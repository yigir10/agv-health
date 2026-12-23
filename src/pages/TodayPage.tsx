import { Check, Dumbbell, Play, Scale, Settings } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { SyncBanner } from '../components/SyncBanner';
import { useApp } from '../context/AppContext';
import { addDaysISO, computeWeightTrend, formatRuDate, getWeekdayISO, todayISO, WEEKDAY_LABELS } from '../lib/dates';
import { fmtNum, parseNum, round1 } from '../lib/numbers';
import { enqueueWeight, loadActiveDraft } from '../lib/offlineQueue';
import { supabase } from '../lib/supabase';
import type { AppTab, FoodLog, WeightLog } from '../types/database';

interface TodayPageProps {
  onNavigate: (tab: AppTab) => void;
  onOpenSettings: () => void;
}

export function TodayPage({ onNavigate, onOpenSettings }: TodayPageProps) {
  const { user, profile, showToast, refreshProfile, dataVersion } = useApp();
  const [today, setToday] = useState(() => todayISO());
  const [activeDraftName, setActiveDraftName] = useState<string | null>(() => loadActiveDraft()?.name ?? null);

  useEffect(() => {
    const refreshLocal = () => {
      const next = todayISO();
      setToday((prev) => (prev === next ? prev : next));
      setActiveDraftName(loadActiveDraft()?.name ?? null);
    };
    const id = window.setInterval(refreshLocal, 60_000);
    document.addEventListener('visibilitychange', refreshLocal);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', refreshLocal);
    };
  }, []);

  const [todayWeight, setTodayWeight] = useState<number | null>(null);
  const [weightInput, setWeightInput] = useState('');
  const [savingWeight, setSavingWeight] = useState(false);

  const [foodTotals, setFoodTotals] = useState({ kcal: 0, protein: 0, fat: 0, carbs: 0 });
  const [workoutDoneToday, setWorkoutDoneToday] = useState(false);
  const [plannedName, setPlannedName] = useState<string | null>(null);
  const [weekDelta, setWeekDelta] = useState<number | null>(null);

  const loadData = useCallback(async () => {
    if (!user) return;
    setActiveDraftName(loadActiveDraft()?.name ?? null);
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);

    const [weightRes, foodRes, workoutRes, weightHistRes] = await Promise.all([
      supabase
        .from('weight_logs')
        .select('weight_kg')
        .eq('user_id', user.id)
        .eq('log_date', today)
        .maybeSingle(),
      supabase
        .from('food_logs')
        .select('kcal, protein, fat, carbs')
        .eq('user_id', user.id)
        .eq('log_date', today),
      supabase
        .from('workouts')
        .select('id')
        .eq('user_id', user.id)
        .gte('finished_at', startOfDay.toISOString())
        .limit(1),
      supabase
        .from('weight_logs')
        .select('log_date, weight_kg')
        .eq('user_id', user.id)
        .order('log_date', { ascending: false })
        .limit(30),
    ]);

    if (weightRes.data) {
      const w = Number(weightRes.data.weight_kg);
      setTodayWeight(w);
      setWeightInput(String(w));
    }

    const rows = (foodRes.data ?? []) as Pick<FoodLog, 'kcal' | 'protein' | 'fat' | 'carbs'>[];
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
    setWorkoutDoneToday((workoutRes.data?.length ?? 0) > 0);

    const trend = computeWeightTrend((weightHistRes.data ?? []) as WeightLog[]);
    if (trend.length >= 2) {
      const last = trend[trend.length - 1];
      const cutoff = addDaysISO(last.log_date, -7);
      const older = [...trend].reverse().find((p) => p.log_date <= cutoff) ?? trend[0];
      setWeekDelta(Math.round((last.trend - older.trend) * 10) / 10);
    } else {
      setWeekDelta(null);
    }

    const { data: plan } = await supabase
      .from('workout_schedule')
      .select('template_id')
      .eq('user_id', user.id)
      .eq('weekday', getWeekdayISO(today))
      .maybeSingle();
    if (plan) {
      const { data: tpl } = await supabase
        .from('workout_templates')
        .select('name')
        .eq('id', plan.template_id)
        .maybeSingle();
      setPlannedName(tpl?.name ?? null);
    } else {
      setPlannedName(null);
    }
  }, [user, today]);

  useEffect(() => {
    void loadData();
  }, [loadData, dataVersion]);

  const saveWeight = async () => {
    if (!user) return;
    const val = round1(parseNum(weightInput));
    if (val < 20 || val > 350) {
      showToast('Введи корректный вес в кг', 'info');
      return;
    }
    setSavingWeight(true);
    setTodayWeight(val);

    if (!navigator.onLine) {
      enqueueWeight({ user_id: user.id, log_date: today, weight_kg: val });
      setSavingWeight(false);
      showToast('Нет сети — вес сохранён в очередь', 'info');
      return;
    }

    const { error } = await supabase
      .from('weight_logs')
      .upsert(
        { user_id: user.id, log_date: today, weight_kg: val },
        { onConflict: 'user_id,log_date' },
      );

    setSavingWeight(false);
    if (error) {
      enqueueWeight({ user_id: user.id, log_date: today, weight_kg: val });
      showToast('Сохранено локально, отправим позже', 'info');
    } else {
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

  return (
    <div className="max-w-lg mx-auto px-4 pt-4 pb-nav-safe pt-safe space-y-4">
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
      <button
        type="button"
        onClick={() => onNavigate('food')}
        className="card w-full text-left space-y-4 active:opacity-85 transition-opacity"
      >
        <div className="flex items-end justify-between">
          <div>
            <p className="text-xs text-muted mb-1">Питание</p>
            <div className="text-3xl font-bold tabular-nums">
              {Math.round(foodTotals.kcal)}
              <span className="text-base font-normal text-muted"> / {kcalGoal} ккал</span>
            </div>
          </div>
          <div className="text-right tabular-nums">
            <div className="text-xs text-muted">{kcalLeft >= 0 ? 'Осталось' : 'Превышение'}</div>
            <div className={`text-sm font-semibold ${kcalLeft < 0 ? 'text-danger' : 'text-accent'}`}>
              {Math.abs(kcalLeft)} ккал
            </div>
          </div>
        </div>

        <div className="h-2 rounded-full bg-surface-2 overflow-hidden">
          <div className="h-full bg-accent transition-all" style={{ width: `${kcalPct}%` }} />
        </div>

        <div className="grid grid-cols-3 gap-3 tabular-nums">
          {[
            { label: 'Белки', val: foodTotals.protein, goal: pGoal, color: 'bg-protein' },
            { label: 'Жиры', val: foodTotals.fat, goal: fGoal, color: 'bg-fat' },
            { label: 'Углеводы', val: foodTotals.carbs, goal: cGoal, color: 'bg-carbs' },
          ].map((m) => {
            const pct = Math.min(100, Math.round((m.val / Math.max(1, m.goal)) * 100));
            return (
              <div key={m.label} className="space-y-1.5">
                <div className="flex justify-between text-[11px]">
                  <span className="text-muted">{m.label}</span>
                  <span>
                    {fmtNum(m.val)}/{m.goal}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-surface-2 overflow-hidden">
                  <div className={`h-full ${m.color}`} style={{ width: `${pct}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      </button>

      {/* Вес тела */}
      <div className="card space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-medium">
            <Scale className="w-4 h-4 text-accent" />
            <span>Вес сегодня</span>
          </div>
          {todayWeight !== null && (
            <span className="text-lg font-bold tabular-nums">{fmtNum(todayWeight)} кг</span>
          )}
        </div>
        {weekDelta !== null && (
          <p className="text-xs text-muted">
            Тренд за неделю:{' '}
            <span
              className={`font-medium tabular-nums ${
                weekDelta < -0.05 ? 'text-ok' : weekDelta > 0.05 ? 'text-danger' : 'text-muted'
              }`}
            >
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
