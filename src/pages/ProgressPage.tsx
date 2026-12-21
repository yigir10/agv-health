import { Trash2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useApp } from '../context/AppContext';
import { addDaysISO, computeWeightTrend, formatShortDate, todayISO } from '../lib/dates';
import { fmtNum } from '../lib/numbers';
import { supabase } from '../lib/supabase';
import type { Exercise, WeightLog, WorkoutSet } from '../types/database';

type ProgressMode = 'weight' | 'exercises';
type RangeDays = 30 | 90 | 365 | 0;

export function ProgressPage() {
  const { user, refreshProfile } = useApp();
  const [mode, setMode] = useState<ProgressMode>('weight');
  const [rangeDays, setRangeDays] = useState<RangeDays>(30);

  const [weights, setWeights] = useState<WeightLog[]>([]);
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [sets, setSets] = useState<WorkoutSet[]>([]);
  const [selectedExId, setSelectedExId] = useState<string>('');

  const loadData = useCallback(async () => {
    if (!user) return;
    const [wRes, exRes, sRes] = await Promise.all([
      supabase.from('weight_logs').select('*').eq('user_id', user.id).order('log_date'),
      supabase.from('exercises').select('*').eq('user_id', user.id).order('name'),
      supabase
        .from('workout_sets')
        .select('*')
        .eq('user_id', user.id)
        .eq('completed', true)
        .order('created_at'),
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
  }, [user, selectedExId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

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
    const { error } = await supabase.from('weight_logs').delete().eq('id', id);
    if (error) return;
    setWeights((prev) => prev.filter((w) => w.id !== id));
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

  return (
    <div className="max-w-lg mx-auto px-4 pt-4 pb-nav-safe pt-safe space-y-4">
      <h1 className="text-2xl font-bold">Прогресс</h1>

      <div className="grid grid-cols-2 gap-1.5 bg-surface p-1 rounded-xl border border-border">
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
                {trendDelta !== null
                  ? `${trendDelta > 0 ? '+' : ''}${fmtNum(trendDelta)} кг`
                  : '—'}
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
                  <div key={w.id} className="py-2 flex items-center justify-between tabular-nums">
                    <span className="text-sm text-muted">{formatShortDate(w.log_date)}</span>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold">{fmtNum(w.weight_kg)} кг</span>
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
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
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
      )}
    </div>
  );
}
