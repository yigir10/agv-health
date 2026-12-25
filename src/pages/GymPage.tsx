import { CalendarDays, Pencil, Play, Plus, Repeat, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { SyncBanner } from '../components/SyncBanner';
import { useApp } from '../context/AppContext';
import { formatShortDate, getWeekdayISO, todayISO, WEEKDAY_LABELS, WEEKDAY_SHORT } from '../lib/dates';
import { safeUUID } from '../lib/numbers';
import { cachedFetch } from '../lib/offlineCache';
import { getQueuedWorkouts, loadActiveDraft } from '../lib/offlineQueue';
import { supabase } from '../lib/supabase';
import type {
  ActiveWorkoutDraft,
  Exercise,
  Workout,
  WorkoutSchedule,
  WorkoutSet,
  WorkoutTemplate,
  WorkoutTemplateItem,
} from '../types/database';
import { ActiveWorkoutView } from './ActiveWorkoutView';

interface TemplateWithItems extends WorkoutTemplate {
  items: WorkoutTemplateItem[];
}

export function GymPage() {
  const { user, showToast, dataVersion } = useApp();

  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [templates, setTemplates] = useState<TemplateWithItems[]>([]);
  const [history, setHistory] = useState<Workout[]>([]);
  const [schedule, setSchedule] = useState<WorkoutSchedule[]>([]);
  const [activeDraft, setActiveDraft] = useState<ActiveWorkoutDraft | null>(() =>
    loadActiveDraft(user?.id),
  );

  useEffect(() => {
    setActiveDraft(loadActiveDraft(user?.id));
  }, [user?.id]);

  // Конструктор шаблона
  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [editingTemplateId, setEditingTemplateId] = useState<string | null>(null);
  const [tplName, setTplName] = useState('');
  const [tplItems, setTplItems] = useState<Array<{ exerciseId: string; sets: number; reps: number }>>([]);
  const [savingTpl, setSavingTpl] = useState(false);
  const [savingScheduleDay, setSavingScheduleDay] = useState<number | null>(null);
  const [selectedDay, setSelectedDay] = useState<number>(() => getWeekdayISO(todayISO()));

  const loadGymData = useCallback(async () => {
    if (!user) return;
    const [exRes, tplRes, itemRes, wRes, schRes] = await Promise.all([
      cachedFetch<Exercise[]>(user.id, 'gym_exercises', () =>
        supabase.from('exercises').select('*').eq('user_id', user.id).order('name'),
      ),
      cachedFetch<WorkoutTemplate[]>(user.id, 'gym_templates', () =>
        supabase
          .from('workout_templates')
          .select('*')
          .eq('user_id', user.id)
          .order('sort_order'),
      ),
      cachedFetch<WorkoutTemplateItem[]>(user.id, 'gym_template_items', () =>
        supabase
          .from('workout_template_items')
          .select('*')
          .eq('user_id', user.id)
          .order('sort_order'),
      ),
      cachedFetch<Workout[]>(user.id, 'gym_history', () =>
        supabase
          .from('workouts')
          .select('*')
          .eq('user_id', user.id)
          .order('finished_at', { ascending: false })
          .limit(12),
      ),
      cachedFetch<WorkoutSchedule[]>(user.id, 'gym_schedule', () =>
        supabase.from('workout_schedule').select('*').eq('user_id', user.id),
      ),
    ]);

    if (exRes.data) setExercises(exRes.data);

    const queuedHistory: Workout[] = getQueuedWorkouts(user.id).map((w) => ({
      id: w.id,
      user_id: w.user_id,
      template_id: w.template_id,
      name: w.name,
      started_at: w.started_at,
      finished_at: w.finished_at,
      created_at: w.finished_at,
    }));
    const serverHistory = wRes.data ?? [];
    const queuedIds = new Set(queuedHistory.map((w) => w.id));
    const mergedHistory = [
      ...queuedHistory,
      ...serverHistory.filter((w) => !queuedIds.has(w.id)),
    ]
      .sort((a, b) => b.finished_at.localeCompare(a.finished_at))
      .slice(0, 12);
    if (wRes.data || queuedHistory.length > 0) setHistory(mergedHistory);
    if (schRes.data) setSchedule(schRes.data);

    const tpls = (tplRes.data ?? []) as WorkoutTemplate[];
    const items = (itemRes.data ?? []) as WorkoutTemplateItem[];
    if (tplRes.data) {
      setTemplates(
        tpls.map((t) => ({
          ...t,
          items: items.filter((it) => it.template_id === t.id),
        })),
      );
    }
  }, [user]);

  useEffect(() => {
    void loadGymData();
  }, [loadGymData, dataVersion]);

  const exerciseName = (id: string) => exercises.find((e) => e.id === id)?.name ?? 'Упражнение';

  const startTemplate = (tpl: TemplateWithItems) => {
    if (!user) return;
    const draft: ActiveWorkoutDraft = {
      id: safeUUID(),
      user_id: user.id,
      templateId: tpl.id,
      name: tpl.name,
      startedAt: new Date().toISOString(),
      exercises: tpl.items.map((it) => {
        const reps = Math.max(1, Math.min(100, Number(it.target_reps) || 10));
        return {
          exerciseId: it.exercise_id,
          name: exerciseName(it.exercise_id),
          sets: Array.from({ length: it.target_sets }, () => ({
            id: safeUUID(),
            weight: '',
            reps: String(reps),
            completed: false,
          })),
        };
      }),
    };
    setActiveDraft(draft);
  };

  const openNewTemplate = () => {
    setEditingTemplateId(null);
    setTplName('');
    setTplItems([]);
    setShowTemplateModal(true);
  };

  const openEditTemplate = (tpl: TemplateWithItems) => {
    setEditingTemplateId(tpl.id);
    setTplName(tpl.name);
    setTplItems(
      [...tpl.items]
        .sort((a, b) => a.sort_order - b.sort_order)
        .map((it) => ({
          exerciseId: it.exercise_id,
          sets: Math.max(1, Math.min(20, Number(it.target_sets) || 3)),
          reps: Math.max(1, Math.min(100, Number(it.target_reps) || 10)),
        })),
    );
    setShowTemplateModal(true);
  };

  const closeTemplateModal = () => {
    setShowTemplateModal(false);
    setEditingTemplateId(null);
    setTplName('');
    setTplItems([]);
  };

  const startEmpty = () => {
    if (!user) return;
    setActiveDraft({
      id: safeUUID(),
      user_id: user.id,
      templateId: null,
      name: 'Тренировка',
      startedAt: new Date().toISOString(),
      exercises: [],
    });
  };

  const deleteTemplate = async (id: string) => {
    if (!user) return;
    if (!window.confirm('Удалить этот шаблон?')) return;
    const { error } = await supabase
      .from('workout_templates')
      .delete()
      .eq('id', id)
      .eq('user_id', user.id);
    if (error) {
      showToast('Не удалось удалить шаблон', 'error');
      return;
    }
    showToast('Шаблон удалён', 'info');
    void loadGymData();
  };

  const saveTemplate = async () => {
    if (!user || savingTpl) return;
    if (!tplName.trim() || tplItems.length === 0) {
      showToast('Укажи название и добавь хотя бы 1 упражнение', 'info');
      return;
    }
    setSavingTpl(true);
    try {
      const oldItemIds = editingTemplateId
        ? (templates.find((t) => t.id === editingTemplateId)?.items ?? []).map((it) => it.id)
        : [];
      let templateId = editingTemplateId;
      if (editingTemplateId) {
        const { error: updErr } = await supabase
          .from('workout_templates')
          .update({ name: tplName.trim() })
          .eq('id', editingTemplateId)
          .eq('user_id', user.id);
        if (updErr) {
          showToast('Не удалось сохранить шаблон', 'error');
          return;
        }
      } else {
        const { data: tpl, error } = await supabase
          .from('workout_templates')
          .insert({
            user_id: user.id,
            name: tplName.trim(),
            sort_order: templates.length,
          })
          .select('*')
          .single();

        if (error || !tpl) {
          showToast('Не удалось создать шаблон', 'error');
          return;
        }
        templateId = (tpl as WorkoutTemplate).id;
      }

      // Сначала вставляем новые упражнения, потом удаляем старые по их id:
      // если вставка не удалась, старый состав шаблона не теряется.
      const { error: itemsErr } = await supabase.from('workout_template_items').insert(
        tplItems.map((it, idx) => ({
          user_id: user.id,
          template_id: templateId,
          exercise_id: it.exerciseId,
          sort_order: idx,
          target_sets: Math.max(1, Math.min(20, Math.round(it.sets))),
          target_reps: Math.max(1, Math.min(100, Math.round(it.reps))),
        })),
      );

      if (itemsErr) {
        showToast('Не удалось сохранить упражнения шаблона', 'error');
        void loadGymData();
        return;
      }

      if (editingTemplateId && oldItemIds.length > 0) {
        const { error: delErr } = await supabase
          .from('workout_template_items')
          .delete()
          .eq('template_id', editingTemplateId)
          .eq('user_id', user.id)
          .in('id', oldItemIds);
        if (delErr) {
          showToast('Упражнения добавлены, но старые не удалились — проверь шаблон', 'error');
          void loadGymData();
          return;
        }
      }

      const wasEditing = Boolean(editingTemplateId);
      closeTemplateModal();
      showToast(wasEditing ? 'Шаблон сохранён' : 'Шаблон создан', 'ok');
      void loadGymData();
    } finally {
      setSavingTpl(false);
    }
  };

  const todayWeekday = getWeekdayISO(todayISO());
  const scheduleMap = new Map(schedule.map((s) => [s.weekday, s.template_id]));
  const todayTemplateId = scheduleMap.get(todayWeekday) ?? '';
  const todayTemplate = templates.find((t) => t.id === todayTemplateId) ?? null;

  const saveScheduleDay = async (weekday: number, templateId: string) => {
    if (!user || savingScheduleDay !== null) return;
    setSavingScheduleDay(weekday);
    try {
      if (!templateId) {
        const { error } = await supabase
          .from('workout_schedule')
          .delete()
          .eq('user_id', user.id)
          .eq('weekday', weekday);
        if (error) {
          showToast('Не удалось убрать тренировку из расписания', 'error');
          return;
        }
        setSchedule((prev) => prev.filter((s) => s.weekday !== weekday));
        return;
      }
      const { error } = await supabase
        .from('workout_schedule')
        .upsert(
          { user_id: user.id, weekday, template_id: templateId, updated_at: new Date().toISOString() },
          { onConflict: 'user_id,weekday' },
        );
      if (error) {
        showToast('Не удалось сохранить расписание', 'error');
        return;
      }
      setSchedule((prev) => [
        ...prev.filter((s) => s.weekday !== weekday),
        { user_id: user.id, weekday, template_id: templateId, updated_at: new Date().toISOString() },
      ]);
      showToast('Расписание сохранено', 'ok');
    } finally {
      setSavingScheduleDay(null);
    }
  };

  const repeatWorkout = async (w: Workout) => {
    if (!user) return;
    const { data, error } = await supabase
      .from('workout_sets')
      .select('*')
      .eq('user_id', user.id)
      .eq('workout_id', w.id)
      .order('set_number');
    if (error) {
      showToast('Не удалось загрузить тренировку', 'error');
      return;
    }
    const saved = (data ?? []) as WorkoutSet[];
    if (saved.length === 0) {
      showToast('В этой тренировке не было подходов', 'info');
      return;
    }
    const order: string[] = [];
    const byEx = new Map<string, WorkoutSet[]>();
    for (const s of saved) {
      if (!byEx.has(s.exercise_id)) {
        byEx.set(s.exercise_id, []);
        order.push(s.exercise_id);
      }
      byEx.get(s.exercise_id)!.push(s);
    }
    const draft: ActiveWorkoutDraft = {
      id: safeUUID(),
      user_id: user.id,
      templateId: w.template_id,
      name: w.name,
      startedAt: new Date().toISOString(),
      exercises: order.map((exId) => ({
        exerciseId: exId,
        name: exerciseName(exId),
        sets: (byEx.get(exId) ?? []).map((s) => ({
          id: safeUUID(),
          weight: Number(s.weight) > 0 ? String(Number(s.weight)) : '',
          reps: Number(s.reps) > 0 ? String(Number(s.reps)) : '',
          completed: false,
        })),
      })),
    };
    setActiveDraft(draft);
  };

  if (activeDraft) {
    return (
      <ActiveWorkoutView
        initialDraft={activeDraft}
        exercises={exercises}
        onClose={() => setActiveDraft(null)}
        onFinished={() => {
          setActiveDraft(null);
          void loadGymData();
        }}
      />
    );
  }

  return (
    <div className="max-w-lg mx-auto px-4 pt-4 pb-nav-safe pt-safe space-y-4 page-enter">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Зал</h1>
        <button
          type="button"
          className="btn-secondary min-h-[44px] px-3 text-sm"
          onClick={openNewTemplate}
        >
          <Plus className="w-4 h-4" /> Шаблон
        </button>
      </header>

      <SyncBanner />

      {todayTemplate && (
        <div className="card flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <CalendarDays className="w-5 h-5 text-accent shrink-0" />
            <div className="min-w-0">
              <p className="text-xs text-muted">Сегодня по плану</p>
              <p className="font-semibold text-sm truncate">{todayTemplate.name}</p>
            </div>
          </div>
          <button
            type="button"
            className="btn-primary min-h-[44px] px-3 text-sm shrink-0"
            onClick={() => startTemplate(todayTemplate)}
          >
            <Play className="w-4 h-4" fill="currentColor" />
            Начать
          </button>
        </div>
      )}

      <button type="button" className="btn-primary w-full" onClick={startEmpty}>
        <Play className="w-4 h-4" fill="currentColor" />
        Пустая тренировка
      </button>

      <section className="space-y-3">
        <h2 className="text-sm font-medium text-muted">Мои шаблоны</h2>
        {templates.length === 0 ? (
          <div className="card text-sm text-muted text-center py-6">
            Создай свой первый шаблон (например, «Фулбоди А»), чтобы запускать тренировку в одно нажатие.
          </div>
        ) : (
          templates.map((tpl) => (
            <div key={tpl.id} className="card space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-semibold text-base">{tpl.name}</h3>
                  <p className="text-xs text-muted mt-1">
                    {tpl.items
                      .map(
                        (it) =>
                          `${exerciseName(it.exercise_id)} ${it.target_sets}×${it.target_reps}`,
                      )
                      .join(' · ')}
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEditTemplate(tpl)}
                    className="w-11 h-11 rounded-lg text-muted flex items-center justify-center"
                    aria-label="Изменить шаблон"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void deleteTemplate(tpl.id)}
                    className="w-11 h-11 rounded-lg text-muted flex items-center justify-center"
                    aria-label="Удалить шаблон"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <button
                type="button"
                className="btn-secondary w-full"
                onClick={() => startTemplate(tpl)}
              >
                <Play className="w-4 h-4" fill="currentColor" />
                Начать
              </button>
            </div>
          ))
        )}
      </section>

      <section className="space-y-2.5">
        <h2 className="text-sm font-medium text-muted">Расписание по дням</h2>
        <div className="card space-y-3">
          <div className="grid grid-cols-7 gap-1.5">
            {[1, 2, 3, 4, 5, 6, 7].map((wd) => {
              const active = selectedDay === wd;
              const hasPlan = Boolean(scheduleMap.get(wd));
              return (
                <button
                  key={wd}
                  type="button"
                  onClick={() => setSelectedDay(wd)}
                  aria-pressed={active}
                  className={`min-h-[44px] rounded-xl border text-xs font-medium flex flex-col items-center justify-center gap-1 ${
                    active
                      ? 'border-accent bg-accent-soft text-text'
                      : 'border-border bg-surface-2 text-muted'
                  }`}
                >
                  <span>{WEEKDAY_SHORT[wd]}</span>
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${hasPlan ? 'bg-accent' : 'bg-transparent'}`}
                  />
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`text-sm w-8 shrink-0 ${
                selectedDay === todayWeekday ? 'text-accent font-semibold' : 'text-muted'
              }`}
            >
              {WEEKDAY_SHORT[selectedDay]}
            </span>
            <select
              className="field flex-1"
              value={scheduleMap.get(selectedDay) ?? ''}
              disabled={savingScheduleDay !== null}
              onChange={(e) => void saveScheduleDay(selectedDay, e.target.value)}
              aria-label={`Тренировка на ${WEEKDAY_LABELS[selectedDay]}`}
            >
              <option value="">— не задано —</option>
              {templates.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {tpl.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      <section className="space-y-2.5">
        <h2 className="text-sm font-medium text-muted">Последние тренировки</h2>
        {history.length === 0 ? (
          <p className="text-sm text-muted">Пока нет завершённых тренировок.</p>
        ) : (
          <div className="space-y-2">
            {history.map((w) => (
              <div key={w.id} className="card py-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="font-medium text-sm block truncate">{w.name}</span>
                  <span className="text-xs text-muted tabular-nums">
                    {formatShortDate(w.finished_at.slice(0, 10))}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn-secondary min-h-[44px] px-3 text-sm shrink-0"
                  onClick={() => void repeatWorkout(w)}
                >
                  <Repeat className="w-4 h-4" />
                  Повторить
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {showTemplateModal && (
        <div className="sheet-backdrop fixed inset-0 z-50 flex items-end justify-center">
          <div className="sheet-panel w-full max-w-lg bg-surface border-t border-border rounded-t-3xl max-h-[88vh] flex flex-col pb-safe">
            <div className="sheet-handle" />
            <div className="flex items-center justify-between p-4 border-b border-border">
              <h2 className="font-semibold">
                {editingTemplateId ? 'Изменить шаблон' : 'Новый шаблон'}
              </h2>
              <button
                type="button"
                className="w-11 h-11 rounded-lg bg-surface-2 flex items-center justify-center text-muted"
                onClick={closeTemplateModal}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-4 overflow-y-auto">
              <input
                className="field"
                placeholder="Название (например, День А — Верх)"
                value={tplName}
                onChange={(e) => setTplName(e.target.value)}
              />

              {tplItems.length > 0 && (
                <div className="space-y-2">
                  {tplItems.map((it, idx) => (
                    <div
                      key={`${it.exerciseId}-${idx}`}
                      className="flex items-center justify-between gap-2 bg-surface-2 border border-border rounded-xl p-3"
                    >
                      <span className="text-sm font-medium flex-1 truncate">
                        {exerciseName(it.exerciseId)}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs text-muted">подх.</span>
                        <input
                          className="field min-h-[44px] w-14 px-1 text-center tabular-nums"
                          inputMode="numeric"
                          value={String(it.sets)}
                          onChange={(e) => {
                            const val = Math.max(1, Math.min(20, Number(e.target.value) || 1));
                            setTplItems((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, sets: val } : x)),
                            );
                          }}
                        />
                        <span className="text-xs text-muted">повт.</span>
                        <input
                          className="field min-h-[44px] w-14 px-1 text-center tabular-nums"
                          inputMode="numeric"
                          value={String(it.reps)}
                          onChange={(e) => {
                            const val = Math.max(1, Math.min(100, Number(e.target.value) || 1));
                            setTplItems((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, reps: val } : x)),
                            );
                          }}
                        />
                        <button
                          type="button"
                          className="w-11 h-11 rounded-lg text-muted flex items-center justify-center"
                          onClick={() => setTplItems((prev) => prev.filter((_, i) => i !== idx))}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-2">
                <p className="text-xs text-muted">Нажми на упражнение, чтобы добавить:</p>
                <div className="max-h-52 overflow-y-auto space-y-1.5">
                  {exercises.map((ex) => (
                    <button
                      key={ex.id}
                      type="button"
                      className="w-full text-left bg-surface-2 border border-border rounded-xl px-3.5 py-2.5 flex items-center justify-between text-sm"
                      onClick={() =>
                        setTplItems((prev) => [...prev, { exerciseId: ex.id, sets: 3, reps: 10 }])
                      }
                    >
                      <span>{ex.name}</span>
                      <span className="text-xs text-muted">{ex.muscle_group}</span>
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                className="btn-primary w-full"
                disabled={savingTpl}
                onClick={() => void saveTemplate()}
              >
                {savingTpl
                  ? 'Сохраняю...'
                  : editingTemplateId
                    ? 'Сохранить изменения'
                    : 'Сохранить шаблон'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
