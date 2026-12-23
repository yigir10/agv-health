import { Check, Pencil, Scale, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { SyncBanner } from '../components/SyncBanner';
import { useApp } from '../context/AppContext';
import { addDaysISO, computeWeightTrend, formatShortDate, todayISO } from '../lib/dates';
import { fmtNum, parseNum, round1 } from '../lib/numbers';
import { supabase } from '../lib/supabase';
import type { Exercise, FoodLog, WeightLog, Workout, WorkoutSet } from '../types/database';

type ProgressMode = 'weight' | 'exercises' | 'nutrition';
type RangeDays = 30 | 90 | 365 | 0;

export function ProgressPage() {
  const { user, profile, refreshProfile, dataVersion, showToast } = useApp();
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

  const loadData = useCallback(async () => {
    if (!user) return;
    const [wRes, exRes, sRes, foodRes, workoutRes] = await Promise.all([
      supabase.from('weight_logs').select('*').eq('user_id', user.id).order('log_date'),
      supabase.from('exercises').select('*').eq('user_id', user.id).order('name'),
      supabase
        .from('workout_sets')
        .select('*')
        .eq('user_id', user.id)
        .eq('completed', true)
        .order('created_at'),
      supabase
        .from('food_logs')
        .select('*')
        .eq('user_id', user.id)
        .gte('log_date', addDaysISO(todayISO(), -29))
        .order('log_date'),
      supabase
        .from('workouts')
        .select('*')
        .eq('user_id', user.id)
        .order('finished_at', { ascending: false })
        .limit(60),
    ]);

    if (wRes.data) setWeights(wRes.data as WeightLog[]);
    if (exRes.data) setExercises(exRes.data as Exercise[]);
    if (sRes.data) {
      const sData = sRes.data as WorkoutSet[];
      setSets(sData);
      const usedIds = Array.from(new Set(sData.map((x) => x.exercise_id)));
      if (usedIds.length > 0 && !selectedExId) {
        setSelectedExId(usedIds[0]);
      }
    }
    if (foodRes.data) setFoodLogs(foodRes.data as FoodLog[]);
    if (workoutRes.data) setWorkouts(workoutRes.data as Workout[]);
  }, [user, selectedExId]);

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

  const deleteWeight = async (id: string) => {
    if (!user) return;
    if (!window.confirm('Удалить запись веса?')) return;
    const { error } = await supabase
      .from('weight_logs')
      .delete()
      .eq('id', id)
      .eq('user_id', user.id);
    if (error) {
      showToast('Не удалось удалить запись веса', 'error');
      return;
    }
    setWeights((prev) => prev.filter((w) => w.id !== id));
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
    setAddingWeight(true);
    const { error } = await supabase
      .from('weight_logs')
      .upsert(
        { user_id: user.id, log_date: newWeightDate, weight_kg: val },
        { onConflict: 'user_id,log_date' },
      );
    setAddingWeight(false);
    if (error) {
      showToast('Не удалось сохранить вес', 'error');
      return;
    }
    setNewWeight('');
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
    setWeights((prev) =>
      prev
        .map((x) => (x.id === w.id ? { ...x, log_date: editWeightDate, weight_kg: val } : x))
        .sort((a, b) => a.log_date.localeCompare(b.log_date)),
    );
    setEditWeightId(null);
    showToast('Запись веса сохранена', 'ok');
    await refreshProfile();
  };

  const usedExercises = useMemo(() => {
    const ids = new Set(sets.map((s) => s.exercise_id));
    return exercises.filter((e) => ids.has(e.id));
  }, [exercises, sets]);

  const exerciseChart = useMemo(() => {
    if (!selectedExId) return { points: [] as Array<{ label: string; maxWeight: number }>, pr: null as null | { weight: number; reps: number } };
    const exSets = sets.filter((s) => s.exercise_id === selectedExId);
    const byDay = new Map<string, number>();
    let best: { weight: number; reps: number } | null = null;

    for (const s of exSets) {
      const day = s.created_at.slice(0, 10);
      const w = Number(s.weight);
      const r = Number(s.reps);
      if ((byDay.get(day) ?? -1) < w) {
        byDay.set(day, w);
      }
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

    return { points, pr: best };
  }, [sets, selectedExId]);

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
    const now = new Date();
    const weekAgo = new Date(now.getTime() - 7 * 86_400_000).toISOString();
    const workoutsLast7 = workouts.filter((w) => w.finished_at >= weekAgo).length;
    const volumeLast7 = sets
      .filter((s) => s.created_at >= weekAgo)
      .reduce((sum, s) => sum + Number(s.weight) * Number(s.reps), 0);
    const daysSet = new Set(workouts.map((w) => w.finished_at.slice(0, 10)));
    let streak = 0;
    let cursor = todayISO();
    if (!daysSet.has(cursor)) cursor = addDaysISO(cursor, -1);
    while (daysSet.has(cursor)) {
      streak += 1;
      cursor = addDaysISO(cursor, -1);
    }
    return { workoutsLast7, volumeLast7: Math.round(volumeLast7), streak };
  }, [workouts, sets]);

  return (
    <div className="max-w-lg mx-auto px-4 pt-4 pb-nav-safe pt-safe space-y-4">
      <h1 className="text-2xl font-bold">Прогресс</h1>

      <SyncBanner />

      <div className="grid grid-cols-3 gap-1.5 bg-surface p-1 rounded-xl border border-border">
        <button
          type="button"
          onClick={() => setMode('weight')}
          className={`min-h-[42px] rounded-lg text-sm font-medium ${
            mode === 'weight' ? 'bg-accent text-accent-fg' : 'text-muted'
          }`}
        >
          Вес тела
        </button>
        <button
          type="button"
          onClick={() => setMode('exercises')}
          className={`min-h-[42px] rounded-lg text-sm font-medium ${
            mode === 'exercises' ? 'bg-accent text-accent-fg' : 'text-muted'
          }`}
        >
          Упражнения
        </button>
        <button
          type="button"
          onClick={() => setMode('nutrition')}
          className={`min-h-[42px] rounded-lg text-sm font-medium ${
            mode === 'nutrition' ? 'bg-accent text-accent-fg' : 'text-muted'
          }`}
        >
          Питание
        </button>
      </div>

      {mode === 'weight' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-4 gap-1.5">
            {([
              { id: 30, label: '30д' },
              { id: 90, label: '90д' },
              { id: 365, label: 'Год' },
              { id: 0, label: 'Всё' },
            ] as Array<{ id: RangeDays; label: string }>).map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setRangeDays(r.id)}
                className={`min-h-[38px] rounded-xl text-xs font-medium border ${
                  rangeDays === r.id
                    ? 'border-accent bg-accent-soft text-text'
                    : 'border-border bg-surface text-muted'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>

          <div className="card space-y-3">
            <div className="flex items-center gap-2 text-sm font-medium">
              <Scale className="w-4 h-4 text-accent" />
              <span>Записать вес за дату</span>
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
              />
            </div>
            <button
              type="button"
              className="btn-primary w-full min-h-[44px]"
              disabled={addingWeight || !newWeight.trim()}
              onClick={() => void addWeightForDate()}
            >
              {addingWeight ? 'Сохраняю...' : 'Сохранить вес'}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3 tabular-nums">
            <div className="card">
              <div className="text-xs text-muted">Среднее за 7 дней</div>
              <div className="text-2xl font-bold mt-1">
                {latestTrend ? `${fmtNum(latestTrend.trend)} кг` : '—'}
              </div>
            </div>
            <div className="card">
              <div className="text-xs text-muted">Динамика тренда</div>
              <div className="text-2xl font-bold mt-1">
                {trendDelta !== null ? (
                  <span
                    className={
                      trendDelta < -0.05 ? 'text-ok' : trendDelta > 0.05 ? 'text-danger' : ''
                    }
                  >
                    {trendDelta < -0.05 ? '↓' : trendDelta > 0.05 ? '↑' : '→'}{' '}
                    {fmtNum(Math.abs(trendDelta))} кг
                  </span>
                ) : (
                  '—'
                )}
              </div>
            </div>
          </div>

          <div className="card h-64">
            {filteredTrend.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-muted text-center">
                Запиши вес на экране «Сегодня», чтобы увидеть график и 7-дневный тренд.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={filteredTrend} margin={{ top: 8, right: 8, bottom: 0, left: -18 }}>
                  <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
                  <XAxis dataKey="label" stroke="var(--muted)" fontSize={11} />
                  <YAxis stroke="var(--muted)" fontSize={11} domain={['auto', 'auto']} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'var(--surface-2)',
                      border: '1px solid var(--border)',
                      borderRadius: 12,
                      color: 'var(--text)',
                      fontSize: 12,
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="weight_kg"
                    name="Вес"
                    stroke="var(--muted)"
                    strokeWidth={1}
                    dot={{ r: 3, fill: 'var(--muted)' }}
                  />
                  <Line
                    type="monotone"
                    dataKey="trend"
                    name="Тренд 7д"
                    stroke="var(--accent)"
                    strokeWidth={2.5}
                    dot={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>

          {weights.length > 0 && (
            <div className="card space-y-2">
              <h2 className="text-sm font-medium text-muted">История записей</h2>
              <div className="divide-y divide-border max-h-60 overflow-y-auto">
                {[...weights].reverse().slice(0, 30).map((w) => (
                  <div key={w.id} className="py-2 tabular-nums">
                    {editWeightId === w.id ? (
                      <div className="space-y-2">
                        <div className="flex gap-2">
                          <input
                            type="date"
                            className="field flex-1 min-w-0 min-h-[40px] px-2"
                            value={editWeightDate}
                            max={todayISO()}
                            onChange={(e) => setEditWeightDate(e.target.value)}
                            aria-label="Дата записи веса"
                          />
                          <input
                            className="field w-20 shrink-0 min-h-[40px] px-2 text-center"
                            inputMode="decimal"
                            value={editWeightValue}
                            onChange={(e) => setEditWeightValue(e.target.value)}
                            aria-label="Вес в кг"
                          />
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            className="btn-primary flex-1 min-h-[40px] text-sm"
                            disabled={savingWeightEdit}
                            onClick={() => void saveWeightEdit(w)}
                          >
                            <Check className="w-4 h-4" />
                            {savingWeightEdit ? 'Сохраняю...' : 'Сохранить'}
                          </button>
                          <button
                            type="button"
                            className="btn-secondary min-h-[40px] px-3 text-sm"
                            onClick={() => setEditWeightId(null)}
                            aria-label="Отменить редактирование"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between">
                        <span className="text-sm text-muted">{formatShortDate(w.log_date)}</span>
                        <div className="flex items-center gap-1">
                          <span className="text-sm font-semibold">{fmtNum(w.weight_kg)} кг</span>
                          <button
                            type="button"
                            onClick={() => startEditWeight(w)}
                            className="w-8 h-8 rounded-lg text-muted flex items-center justify-center"
                            aria-label="Изменить запись веса"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void deleteWeight(w.id)}
                            className="w-8 h-8 rounded-lg text-muted flex items-center justify-center"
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
            </div>
          )}
        </div>
      ) : mode === 'exercises' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-2 tabular-nums">
            <div className="card p-3">
              <div className="text-[11px] text-muted">За 7 дней</div>
              <div className="text-xl font-bold mt-1">{trainingSummary.workoutsLast7}</div>
              <div className="text-[11px] text-muted">тренировок</div>
            </div>
            <div className="card p-3">
              <div className="text-[11px] text-muted">Объём 7д</div>
              <div className="text-xl font-bold mt-1">{fmtNum(trainingSummary.volumeLast7)}</div>
              <div className="text-[11px] text-muted">кг поднято</div>
            </div>
            <div className="card p-3">
              <div className="text-[11px] text-muted">Серия</div>
              <div className="text-xl font-bold mt-1">{trainingSummary.streak}</div>
              <div className="text-[11px] text-muted">дней подряд</div>
            </div>
          </div>
          {usedExercises.length === 0 ? (
            <div className="card text-sm text-muted text-center py-8">
              Выполни первую тренировку в разделе «Зал», чтобы здесь появился график рабочих весов.
            </div>
          ) : (
            <>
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

              {exerciseChart.pr && (
                <div className="card flex items-center justify-between tabular-nums">
                  <span className="text-sm text-muted">Личный рекорд</span>
                  <span className="text-lg font-bold text-accent">
                    {exerciseChart.pr.weight} кг × {exerciseChart.pr.reps}
                  </span>
                </div>
              )}

              <div className="card h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={exerciseChart.points}
                    margin={{ top: 8, right: 8, bottom: 0, left: -18 }}
                  >
                    <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
                    <XAxis dataKey="label" stroke="var(--muted)" fontSize={11} />
                    <YAxis stroke="var(--muted)" fontSize={11} domain={['auto', 'auto']} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'var(--surface-2)',
                        border: '1px solid var(--border)',
                        borderRadius: 12,
                        color: 'var(--text)',
                        fontSize: 12,
                      }}
                    />
                    <Line
                      type="monotone"
                      dataKey="maxWeight"
                      name="Макс. вес (кг)"
                      stroke="var(--accent)"
                      strokeWidth={2.5}
                      dot={{ r: 3.5, fill: 'var(--accent)' }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {foodLogs.length === 0 ? (
            <div className="card text-sm text-muted text-center py-8">
              Записывай еду на экране «Еда» — здесь появится график калорий за 14 дней и средние за неделю.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-2 tabular-nums">
                <div className="card p-3">
                  <div className="text-[11px] text-muted">Среднее за 7д</div>
                  <div className="text-xl font-bold mt-1">
                    {nutritionSummary.avgKcal !== null ? nutritionSummary.avgKcal : '—'}
                  </div>
                  <div className="text-[11px] text-muted">ккал</div>
                </div>
                <div className="card p-3">
                  <div className="text-[11px] text-muted">Белки за 7д</div>
                  <div className="text-xl font-bold mt-1">
                    {nutritionSummary.avgProtein !== null ? `${nutritionSummary.avgProtein} г` : '—'}
                  </div>
                  <div className="text-[11px] text-muted">в среднем</div>
                </div>
                <div className="card p-3">
                  <div className="text-[11px] text-muted">В цели</div>
                  <div className="text-xl font-bold mt-1">
                    {nutritionSummary.daysOnTarget}/{nutritionSummary.daysLogged}
                  </div>
                  <div className="text-[11px] text-muted">дней</div>
                </div>
              </div>

              <div className="card h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={nutritionDays}
                    margin={{ top: 8, right: 8, bottom: 0, left: -18 }}
                  >
                    <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
                    <XAxis dataKey="label" stroke="var(--muted)" fontSize={11} />
                    <YAxis stroke="var(--muted)" fontSize={11} />
                    <ReferenceLine y={kcalGoal} stroke="var(--accent)" strokeDasharray="4 4" />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'var(--surface-2)',
                        border: '1px solid var(--border)',
                        borderRadius: 12,
                        color: 'var(--text)',
                        fontSize: 12,
                      }}
                    />
                    <Bar dataKey="kcal" name="Калории" fill="var(--accent)" radius={[6, 6, 0, 0]} maxBarSize={18} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <p className="text-[11px] text-muted">
                Калории за последние 14 дней. Пунктир на графике — цель {kcalGoal} ккал.
              </p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
