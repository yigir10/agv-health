import { ChevronLeft, ChevronRight, Copy, Plus, Star, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { FoodAddSheet } from '../components/FoodAddSheet';
import { SyncBanner } from '../components/SyncBanner';
import { useApp } from '../context/AppContext';
import {
  addDaysISO,
  defaultMealByHour,
  formatRuDate,
  formatShortDate,
  MEAL_LABELS,
  MEAL_ORDER,
  todayISO,
} from '../lib/dates';
import { fmtNum, parseNum, round1, safeUUID } from '../lib/numbers';
import { cachedFetch } from '../lib/offlineCache';
import {
  getQueuedFoods,
  insertFoodLogs,
  removeQueuedFood,
  updateQueuedFood,
  type QueuedFood,
} from '../lib/offlineQueue';
import { supabase } from '../lib/supabase';
import type { FoodItem, FoodLog, MealType } from '../types/database';

interface FoodPageProps {
  quickAdd?: boolean;
  onQuickAddHandled?: () => void;
}

export function FoodPage({ quickAdd = false, onQuickAddHandled }: FoodPageProps) {
  const { user, profile, showToast, dataVersion, syncNow } = useApp();
  const [date, setDate] = useState(() => todayISO());
  const [logs, setLogs] = useState<FoodLog[]>([]);
  const [queuedIds, setQueuedIds] = useState<Set<string>>(() => new Set());
  const [sheetMeal, setSheetMeal] = useState<MealType | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editGrams, setEditGrams] = useState('');
  const [quickFoods, setQuickFoods] = useState<FoodItem[]>([]);
  const [quickMeal, setQuickMeal] = useState<MealType>(() => defaultMealByHour());
  const [addingQuick, setAddingQuick] = useState<string | null>(null);
  const [copyOpen, setCopyOpen] = useState(false);
  const [copySourceDate, setCopySourceDate] = useState('');
  const [copyPreview, setCopyPreview] = useState<
    Array<{ meal: MealType; count: number; kcal: number }> | null
  >(null);
  const [copyingDay, setCopyingDay] = useState(false);

  useEffect(() => {
    if (!quickAdd) return;
    setSheetMeal(defaultMealByHour());
    onQuickAddHandled?.();
  }, [quickAdd, onQuickAddHandled]);

  const loadLogs = useCallback(async () => {
    if (!user) return;
    const queued = getQueuedFoods(user.id, date);
    const res = await cachedFetch<FoodLog[]>(user.id, `food_logs_${date}`, () =>
      supabase
        .from('food_logs')
        .select('*')
        .eq('user_id', user.id)
        .eq('log_date', date)
        .order('created_at', { ascending: true }),
    );
    const server = res.data ?? [];
    setQueuedIds(new Set(queued.map((q) => q.id)));
    const merged = [
      ...server.filter((x) => !queued.some((q) => q.id === x.id)),
      ...queued,
    ].sort((a, b) => a.created_at.localeCompare(b.created_at));
    setLogs(merged);
  }, [user, date]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs, dataVersion]);

  const loadQuickFoods = useCallback(async () => {
    if (!user) return;
    const res = await cachedFetch<FoodItem[]>(user.id, 'quick_foods', () =>
      supabase
        .from('foods')
        .select('*')
        .eq('user_id', user.id)
        .order('is_favorite', { ascending: false })
        .order('last_used_at', { ascending: false })
        .limit(8),
    );
    if (res.data) setQuickFoods(res.data);
  }, [user]);

  useEffect(() => {
    void loadQuickFoods();
  }, [loadQuickFoods, dataVersion]);

  useEffect(() => {
    if (!copyOpen || !user || !copySourceDate) return;
    let cancelled = false;
    setCopyPreview(null);
    supabase
      .from('food_logs')
      .select('meal_type, kcal')
      .eq('user_id', user.id)
      .eq('log_date', copySourceDate)
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          setCopyPreview(null);
          showToast('Не удалось проверить еду за этот день', 'error');
          return;
        }
        const rows = (data ?? []) as Array<{ meal_type: MealType; kcal: number }>;
        setCopyPreview(
          MEAL_ORDER.map((m) => {
            const arr = rows.filter((r) => r.meal_type === m);
            return {
              meal: m,
              count: arr.length,
              kcal: Math.round(arr.reduce((s, r) => s + Number(r.kcal), 0)),
            };
          }),
        );
      });
    return () => {
      cancelled = true;
    };
  }, [copyOpen, copySourceDate, user, showToast]);

  const addQuickFood = async (food: FoodItem) => {
    if (!user) return;
    setAddingQuick(food.id);
    const entry: QueuedFood = {
      id: safeUUID(),
      user_id: user.id,
      log_date: date,
      meal_type: quickMeal,
      food_id: food.id,
      name: food.name,
      grams: 100,
      kcal: round1(Number(food.kcal_per_100)),
      protein: round1(Number(food.protein_per_100)),
      fat: round1(Number(food.fat_per_100)),
      carbs: round1(Number(food.carbs_per_100)),
      created_at: new Date().toISOString(),
    };
    const result = await insertFoodLogs([entry]);
    if (result === 'error') {
      showToast('Не удалось добавить еду. Попробуй ещё раз.', 'error');
      setAddingQuick(null);
      return;
    }
    if (result === 'synced') {
      await supabase
        .from('foods')
        .update({ last_used_at: new Date().toISOString() })
        .eq('id', food.id);
      showToast(`Добавлено: ${food.name}, 100 г`, 'ok');
    } else {
      showToast('Нет сети — запись в очереди, отправим позже', 'info');
      void syncNow();
    }
    setAddingQuick(null);
    void loadLogs();
    void loadQuickFoods();
  };

  const openCopyModal = () => {
    if (!navigator.onLine) {
      showToast('Копирование дней работает только с интернетом', 'info');
      return;
    }
    setCopyPreview(null);
    setCopySourceDate(addDaysISO(date, -1));
    setCopyOpen(true);
  };

  const totals = logs.reduce(
    (acc, r) => ({
      kcal: acc.kcal + Number(r.kcal),
      protein: acc.protein + Number(r.protein),
      fat: acc.fat + Number(r.fat),
      carbs: acc.carbs + Number(r.carbs),
    }),
    { kcal: 0, protein: 0, fat: 0, carbs: 0 },
  );

  const kcalGoal = profile?.kcal_goal ?? 2200;
  const pGoal = profile?.protein_goal ?? 150;
  const fGoal = profile?.fat_goal ?? 70;
  const cGoal = profile?.carbs_goal ?? 240;
  const kcalLeft = Math.round(kcalGoal - totals.kcal);

  const deleteEntry = async (id: string) => {
    if (!user) return;
    if (!window.confirm('Удалить запись?')) return;
    if (queuedIds.has(id)) {
      removeQueuedFood(id, user.id);
      setLogs((prev) => prev.filter((x) => x.id !== id));
      setQueuedIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      showToast('Удалено', 'info');
      void syncNow();
      return;
    }
    if (!navigator.onLine) {
      showToast('Для удаления записи нужен интернет', 'info');
      return;
    }
    const { error } = await supabase
      .from('food_logs')
      .delete()
      .eq('id', id)
      .eq('user_id', user.id);
    if (error) {
      showToast('Не удалось удалить запись', 'error');
      return;
    }
    setLogs((prev) => prev.filter((x) => x.id !== id));
  };

  const saveEditedGrams = async (entry: FoodLog) => {
    if (!user) return;
    const newGrams = Math.max(1, parseNum(editGrams));
    const ratio = newGrams / Math.max(1, Number(entry.grams));
    const updated = {
      grams: round1(newGrams),
      kcal: round1(Number(entry.kcal) * ratio),
      protein: round1(Number(entry.protein) * ratio),
      fat: round1(Number(entry.fat) * ratio),
      carbs: round1(Number(entry.carbs) * ratio),
    };
    if (queuedIds.has(entry.id)) {
      updateQueuedFood(entry.id, updated, user.id);
      setEditingId(null);
      setLogs((prev) => prev.map((x) => (x.id === entry.id ? { ...x, ...updated } : x)));
      showToast('Порция изменена', 'ok');
      void syncNow();
      return;
    }
    if (!navigator.onLine) {
      showToast('Для изменения записи нужен интернет', 'info');
      return;
    }
    const { error } = await supabase
      .from('food_logs')
      .update(updated)
      .eq('id', entry.id)
      .eq('user_id', user.id);
    if (error) {
      showToast('Не удалось сохранить вес порции', 'error');
      return;
    }
    setEditingId(null);
    setLogs((prev) => prev.map((x) => (x.id === entry.id ? { ...x, ...updated } : x)));
  };

  const copyMealFromDate = async (meal: MealType, sourceDate: string, silent = false) => {
    if (!user) return 0;
    if (!navigator.onLine) {
      showToast('Копирование работает только с интернетом', 'info');
      return 0;
    }
    if (sourceDate === date) {
      showToast('Выбери другой день для копирования', 'info');
      return 0;
    }
    const { data, error: readErr } = await supabase
      .from('food_logs')
      .select('name, food_id, grams, kcal, protein, fat, carbs')
      .eq('user_id', user.id)
      .eq('log_date', sourceDate)
      .eq('meal_type', meal);

    if (readErr) {
      showToast('Не удалось прочитать еду за этот день', 'error');
      return 0;
    }
    if (!data || data.length === 0) {
      if (!silent) {
        showToast(`На ${formatShortDate(sourceDate)} в этом приёме было пусто`, 'info');
      }
      return 0;
    }

    const { error } = await supabase.from('food_logs').insert(
      data.map((r) => ({
        user_id: user.id,
        log_date: date,
        meal_type: meal,
        food_id: r.food_id,
        name: r.name,
        grams: r.grams,
        kcal: r.kcal,
        protein: r.protein,
        fat: r.fat,
        carbs: r.carbs,
      })),
    );
    if (error) {
      showToast('Не удалось скопировать приём', 'error');
      return 0;
    }
    if (!silent) {
      showToast(`Скопировано за ${formatShortDate(sourceDate)}`, 'ok');
    }
    void loadLogs();
    return data.length;
  };

  const copyWholeDay = async (sourceDate: string) => {
    if (!user || copyingDay) return;
    if (!navigator.onLine) {
      showToast('Копирование работает только с интернетом', 'info');
      return;
    }
    if (sourceDate === date) {
      showToast('Выбери другой день для копирования', 'info');
      return;
    }
    setCopyingDay(true);
    const { data, error: readErr } = await supabase
      .from('food_logs')
      .select('meal_type, name, food_id, grams, kcal, protein, fat, carbs')
      .eq('user_id', user.id)
      .eq('log_date', sourceDate);
    if (readErr) {
      setCopyingDay(false);
      showToast('Не удалось прочитать еду за этот день', 'error');
      return;
    }
    if (!data || data.length === 0) {
      setCopyingDay(false);
      showToast(`На ${formatShortDate(sourceDate)} еды не было`, 'info');
      return;
    }
    const { error } = await supabase.from('food_logs').insert(
      data.map((r) => ({
        user_id: user.id,
        log_date: date,
        meal_type: r.meal_type,
        food_id: r.food_id,
        name: r.name,
        grams: r.grams,
        kcal: r.kcal,
        protein: r.protein,
        fat: r.fat,
        carbs: r.carbs,
      })),
    );
    setCopyingDay(false);
    if (error) {
      showToast('Не удалось скопировать день', 'error');
      return;
    }
    showToast(`Скопировано за ${formatShortDate(sourceDate)}: ${data.length} записей`, 'ok');
    setCopyOpen(false);
    void loadLogs();
  };

  return (
    <div className="max-w-lg mx-auto px-4 pt-4 pb-nav-safe pt-safe space-y-4 page-enter">
      <header className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => setDate((d) => addDaysISO(d, -1))}
          className="w-11 h-11 rounded-xl bg-surface border border-border flex items-center justify-center"
          aria-label="Предыдущий день"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>
        <h1 className="text-lg font-semibold">{formatRuDate(date)}</h1>
        <button
          type="button"
          onClick={() => setDate((d) => addDaysISO(d, 1))}
          className="w-11 h-11 rounded-xl bg-surface border border-border flex items-center justify-center"
          aria-label="Следующий день"
        >
          <ChevronRight className="w-5 h-5" />
        </button>
      </header>

      <SyncBanner />

      <div className="card space-y-3 tabular-nums">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-xs text-muted">Съедено</div>
            <div className="text-2xl font-bold">
              {Math.round(totals.kcal)}{' '}
              <span className="text-sm font-normal text-muted">/ {kcalGoal} ккал</span>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className={`text-sm font-semibold ${kcalLeft < 0 ? 'text-danger' : 'text-accent'}`}>
              {kcalLeft >= 0 ? `Осталось ${kcalLeft}` : `Сверх +${Math.abs(kcalLeft)}`}
            </span>
            <button
              type="button"
              onClick={openCopyModal}
              className="w-11 h-11 shrink-0 rounded-xl bg-surface-2 border border-border flex items-center justify-center text-muted"
              aria-label="Скопировать еду из другого дня"
              title="Скопировать еду из другого дня"
            >
              <Copy className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3">
          {[
            { label: 'Б', val: totals.protein, goal: pGoal, color: 'bg-protein' },
            { label: 'Ж', val: totals.fat, goal: fGoal, color: 'bg-fat' },
            { label: 'У', val: totals.carbs, goal: cGoal, color: 'bg-carbs' },
          ].map((m) => (
            <div key={m.label} className="space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-muted">{m.label}</span>
                <span>
                  {fmtNum(m.val)}/{m.goal}
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-surface-2 overflow-hidden">
                <div
                  className={`bar-fill h-full ${m.color}`}
                  style={{ width: `${Math.min(100, (m.val / Math.max(1, m.goal)) * 100)}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      {quickFoods.length > 0 && (
        <section className="card space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-medium">
              <Star className="w-4 h-4 text-accent" />
              <span>Быстрое добавление</span>
            </div>
            <span className="text-[11px] text-muted">100 г в один тап</span>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {MEAL_ORDER.map((m) => (
              <button
                key={m}
                type="button"
                className={`min-h-[44px] rounded-xl text-xs font-medium border ${
                  quickMeal === m
                    ? 'border-accent bg-accent-soft text-text'
                    : 'border-border bg-surface-2 text-muted'
                }`}
                onClick={() => setQuickMeal(m)}
              >
                {MEAL_LABELS[m]}
              </button>
            ))}
          </div>
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar -mx-4 px-4">
            {quickFoods.map((f) => (
              <button
                key={f.id}
                type="button"
                disabled={addingQuick === f.id}
                onClick={() => void addQuickFood(f)}
                className="shrink-0 min-h-[44px] px-3 rounded-xl bg-surface-2 border border-border text-xs flex items-center gap-1.5 active:opacity-80 disabled:opacity-50"
              >
                {f.is_favorite && (
                  <Star className="w-3.5 h-3.5 text-accent shrink-0" fill="currentColor" />
                )}
                <span>{f.name}</span>
                <span className="text-muted tabular-nums">
                  {addingQuick === f.id ? '...' : `${Math.round(Number(f.kcal_per_100))} ккал`}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      <div className="space-y-3">
        {MEAL_ORDER.map((meal) => {
          const mealLogs = logs.filter((r) => r.meal_type === meal);
          const mealKcal = Math.round(mealLogs.reduce((s, r) => s + Number(r.kcal), 0));
          const isEmpty = mealLogs.length === 0;
          return (
            <section key={meal} className={isEmpty ? 'card !p-0' : 'card space-y-2.5'}>
              <div className={`flex items-center justify-between ${isEmpty ? 'py-2.5 px-3.5' : ''}`}>
                <div className="flex items-baseline gap-2">
                  <h2 className="font-semibold">{MEAL_LABELS[meal]}</h2>
                  <span className="text-xs text-muted tabular-nums">{mealKcal} ккал</span>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void copyMealFromDate(meal, addDaysISO(date, -1))}
                    className="min-h-[44px] px-2 rounded-lg text-xs text-muted bg-surface-2 border border-border flex items-center gap-1"
                    title="Повторить вчерашний"
                  >
                    <Copy className="w-3.5 h-3.5" /> Вчера
                  </button>
                  <button
                    type="button"
                    onClick={() => setSheetMeal(meal)}
                    className="w-11 h-11 rounded-lg bg-surface-2 border border-border flex items-center justify-center text-accent"
                    aria-label="Добавить в приём"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {mealLogs.length > 0 && (
                <div className="divide-y divide-border">
                  {mealLogs.map((entry) => (
                    <div key={entry.id} className="py-2 first:pt-0 last:pb-0">
                      {editingId === entry.id ? (
                        <div className="flex items-center gap-2">
                          <span className="text-sm flex-1 truncate">{entry.name}</span>
                          <input
                            className="field min-h-[44px] w-20 px-2 text-center tabular-nums"
                            inputMode="decimal"
                            value={editGrams}
                            onChange={(e) => setEditGrams(e.target.value)}
                          />
                          <button
                            type="button"
                            className="btn-primary min-h-[44px] px-3 text-xs"
                            onClick={() => void saveEditedGrams(entry)}
                          >
                            Ок
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            className="flex-1 text-left"
                            onClick={() => {
                              setEditingId(entry.id);
                              setEditGrams(String(entry.grams));
                            }}
                          >
                            <div className="text-sm">{entry.name}</div>
                            <div className="text-xs text-muted tabular-nums">
                              {fmtNum(entry.grams)} г · Б {fmtNum(entry.protein)} · Ж{' '}
                              {fmtNum(entry.fat)} · У {fmtNum(entry.carbs)}
                              {queuedIds.has(entry.id) && (
                                <span className="text-accent"> · ждёт отправки</span>
                              )}
                            </div>
                          </button>
                          <span className="text-sm font-medium tabular-nums shrink-0">
                            {Math.round(entry.kcal)}
                          </span>
                          <button
                            type="button"
                            onClick={() => void deleteEntry(entry.id)}
                            className="w-11 h-11 rounded-lg text-muted flex items-center justify-center shrink-0"
                            aria-label="Удалить запись"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          );
        })}
      </div>

      {/* Главная кнопка + */}
      <button
        type="button"
        onClick={() => setSheetMeal(defaultMealByHour())}
        className="fab fixed right-4 z-30 w-14 h-14 rounded-2xl flex items-center justify-center"
        style={{ bottom: 'calc(76px + env(safe-area-inset-bottom, 0px))' }}
        aria-label="Добавить еду"
      >
        <Plus className="w-7 h-7" strokeWidth={2.5} />
      </button>

      {copyOpen && (
        <div className="sheet-backdrop fixed inset-0 z-50 flex items-end justify-center">
          <div className="sheet-panel w-full max-w-lg bg-surface border-t border-border rounded-t-3xl max-h-[85vh] flex flex-col pb-safe">
            <div className="sheet-handle" />
            <div className="flex items-center justify-between p-4 border-b border-border">
              <h2 className="font-semibold">Скопировать еду из дня</h2>
              <button
                type="button"
                className="w-11 h-11 rounded-lg bg-surface-2 flex items-center justify-center text-muted"
                onClick={() => setCopyOpen(false)}
                aria-label="Закрыть"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-4 overflow-y-auto">
              <div className="space-y-1.5">
                <label className="text-xs text-muted block">День-источник</label>
                <input
                  type="date"
                  className="field w-full"
                  value={copySourceDate}
                  max={date}
                  onChange={(e) => setCopySourceDate(e.target.value)}
                />
              </div>
              {copyPreview && (
                <div className="space-y-2">
                  {copyPreview.map((p) => (
                    <div
                      key={p.meal}
                      className="flex items-center justify-between gap-2 bg-surface-2 border border-border rounded-xl px-3 py-2"
                    >
                      <div>
                        <div className="text-sm font-medium">{MEAL_LABELS[p.meal]}</div>
                        <div className="text-xs text-muted tabular-nums">
                          {p.count > 0 ? `${p.count} записей · ${p.kcal} ккал` : 'пусто'}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn-secondary min-h-[44px] px-3 text-xs shrink-0"
                        disabled={p.count === 0}
                        onClick={() => {
                          void copyMealFromDate(p.meal, copySourceDate).then((n) => {
                            if (n > 0) setCopyOpen(false);
                          });
                        }}
                      >
                        Копировать
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    className="btn-primary w-full min-h-[44px]"
                    disabled={copyingDay || !copyPreview.some((p) => p.count > 0)}
                    onClick={() => void copyWholeDay(copySourceDate)}
                  >
                    {copyingDay ? 'Копирую...' : 'Скопировать весь день'}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {sheetMeal && (
        <FoodAddSheet
          logDate={date}
          initialMeal={sheetMeal}
          onClose={() => setSheetMeal(null)}
          onSaved={() => {
            setSheetMeal(null);
            void loadLogs();
          }}
        />
      )}
    </div>
  );
}
