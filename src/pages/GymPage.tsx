import { CalendarDays, ChevronDown, ChevronUp, Pencil, Play, Plus, Repeat, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { SyncBanner } from '../components/SyncBanner';
import { useApp } from '../context/AppContext';
import { formatShortDate, getWeekdayISO, todayISO, WEEKDAY_LABELS, WEEKDAY_SHORT } from '../lib/dates';
import { fmtNum, safeUUID } from '../lib/numbers';
import { cachedFetch, removeCache } from '../lib/offlineCache';
import { getQueuedWorkouts, loadActiveDraft, removeQueuedWorkout } from '../lib/offlineQueue';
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

function localDay(ts: string): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts.slice(0, 10);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

interface TemplateWithItems extends WorkoutTemplate {
  items: WorkoutTemplateItem[];
}

interface DraftTemplateItem {
  exerciseId: string;
  setsText: string;
  repsText: string;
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
  const [tplItems, setTplItems] = useState<DraftTemplateItem[]>([]);
  const [tplSearch, setTplSearch] = useState('');
  const [savingTpl, setSavingTpl] = useState(false);
  const [savingScheduleDay, setSavingScheduleDay] = useState<number | null>(null);
  const [selectedDay, setSelectedDay] = useState<number>(() => getWeekdayISO(todayISO()));
  const [detailWorkout, setDetailWorkout] = useState<Workout | null>(null);
  const [detailSets, setDetailSets] = useState<Array<Pick<WorkoutSet, 'exercise_id' | 'set_number' | 'weight' | 'reps'>>>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [deletingWorkoutId, setDeletingWorkoutId] = useState<string | null>(null);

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
          setsText: String(Math.max(1, Math.min(20, Number(it.target_sets) || 3))),
          repsText: String(Math.max(1, Math.min(100, Number(it.target_reps) || 10))),
        })),
    );
    setShowTemplateModal(true);
  };

  const closeTemplateModal = () => {
    setShowTemplateModal(false);
    setEditingTemplateId(null);
    setTplName('');
    setTplItems([]);
    setTplSearch('');
  };

  const moveTplItem = (idx: number, dir: -1 | 1) => {
    setTplItems((prev) => {
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const openWorkoutDetail = async (w: Workout) => {
    if (!user) return;
    setDetailWorkout(w);
    setDetailSets([]);
    const queued = getQueuedWorkouts(user.id).find((q) => q.id === w.id);
    if (queued) {
      setDetailSets([...queued.sets].sort((a, b) => a.set_number - b.set_number));
      return;
    }
    if (!navigator.onLine) {
      showToast('Для просмотра этой тренировки нужен интернет', 'info');
      return;
    }
    setDetailLoading(true);
    try {
      const { data, error } = await supabase
        .from('workout_sets')
        .select('exercise_id, set_number, weight, reps')
        .eq('user_id', user.id)
        .eq('workout_id', w.id)
        .order('set_number');
      if (error) {
        showToast('Не удалось загрузить подходы', 'error');
        return;
      }
      setDetailSets((data ?? []) as Array<Pick<WorkoutSet, 'exercise_id' | 'set_number' | 'weight' | 'reps'>>);
    } finally {
      setDetailLoading(false);
    }
  };

  const deleteWorkout = async (w: Workout) => {
    if (!user || deletingWorkoutId) return;
    if (!window.confirm(`Удалить тренировку «${w.name}»?`)) return;
    setDeletingWorkoutId(w.id);
    try {
      const queued = getQueuedWorkouts(user.id).find((q) => q.id === w.id);
      if (queued) {
        removeQueuedWorkout(user.id, w.id);
        setHistory((prev) => prev.filter((x) => x.id !== w.id));
        if (detailWorkout?.id === w.id) setDetailWorkout(null);
        showToast('Тренировка удалена из очереди', 'info');
        return;
      }
      if (!navigator.onLine) {
        showToast('Для удаления тренировки нужен интернет', 'info');
        return;
      }
      const { error } = await supabase
        .from('workouts')
        .delete()
        .eq('id', w.id)
        .eq('user_id', user.id);
      if (error) {
        showToast('Не удалось удалить тренировку', 'error');
        return;
      }
      setHistory((prev) => prev.filter((x) => x.id !== w.id));
      if (detailWorkout?.id === w.id) setDetailWorkout(null);
      showToast('Тренировка удалена', 'info');
    } finally {
      setDeletingWorkoutId(null);
    }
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
      // А если шаблон только что создан — удаляем пустую запись, чтобы не оставлять «сироту».
      const { error: itemsErr } = await supabase.from('workout_template_items').insert(
        tplItems.map((it, idx) => ({
          user_id: user.id,
          template_id: templateId,
          exercise_id: it.exerciseId,
          sort_order: idx,
          target_sets: Math.max(1, Math.min(20, Math.round(Number(it.setsText) || 3))),
          target_reps: Math.max(1, Math.min(100, Math.round(Number(it.repsText) || 10))),
        })),
      );

      if (itemsErr) {
        if (!editingTemplateId && templateId) {
          await supabase
            .from('workout_templates')
            .delete()
            .eq('id', templateId)
            .eq('user_id', user.id);
        }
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
        removeCache(user.id, `today_plan_${todayISO()}`);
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
      removeCache(user.id, `today_plan_${todayISO()}`);
      showToast('Расписание сохранено', 'ok');
    } finally {
      setSavingScheduleDay(null);
    }
  };

  const repeatWorkout = async (w: Workout) => {
    if (!user) return;
    // Сначала проверяем оффлайн-очередь (работает без интернета для свежих тренировок)
    const queued = getQueuedWorkouts(user.id).find((q) => q.id === w.id);
    let saved: Array<Pick<WorkoutSet, 'exercise_id' | 'set_number' | 'weight' | 'reps'>> = [];
    if (queued) {
      saved = [...queued.sets].sort((a, b) => a.set_number - b.set_number);
    } else {
      if (!navigator.onLine) {
        showToast('Для повтора этой тренировки нужен интернет', 'info');
        return;
      }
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
      saved = (data ?? []) as WorkoutSet[];
    }
    if (saved.length === 0) {
      showToast('В этой тренировке не было подходов', 'info');
      return;
    }
    const order: string[] = [];
    const byEx = new Map<string, Array<Pick<WorkoutSet, 'exercise_id' | 'set_number' | 'weight' | 'reps'>>>();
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

  const todaySets = todayTemplate
    ? todayTemplate.items.reduce((s, it) => s + Number(it.target_sets || 0), 0)
    : 0;

  return (
    <div className="max-w-lg mx-auto px-4 pt-4 pb-nav-safe pt-safe space-y-4 page-enter">
      <header className="flex items-center justify-between gap-3">
        <h1 className="text-[30px] font-bold leading-tight">Зал</h1>
        <button type="button" className="btn-secondary px-3.5" onClick={openNewTemplate}>
          <Plus className="w-[18px] h-[18px]" strokeWidth={2.4} /> Шаблон
        </button>
      </header>

      <SyncBanner />

      {todayTemplate && (
        <section
          className="card !p-5"
          style={{ backgroundImage: 'linear-gradient(135deg, var(--accent-soft), transparent 62%)' }}
        >
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
            <CalendarDays className="w-3.5 h-3.5 text-accent" strokeWidth={2.2} />
            Сегодня по плану
          </div>
          <h2 className="mt-2 text-[26px] font-bold leading-tight">{todayTemplate.name}</h2>
          <p className="mt-1 text-[13px] text-muted tabular-nums">
            {todayTemplate.items.length}{' '}
            {todayTemplate.items.length === 1 ? 'упражнение' : 'упражнений'} · {todaySets}{' '}
            {todaySets === 1 ? 'подход' : 'подходов'}
          </p>
          <button
            type="button"
            className="btn-primary w-full mt-4"
            onClick={() => startTemplate(todayTemplate)}
          >
            <Play className="w-[18px] h-[18px]" fill="currentColor" />
            Начать тренировку
          </button>
        </section>
      )}

      <button type="button" className="btn-secondary w-full" onClick={startEmpty}>
        <Play className="w-[18px] h-[18px]" fill="currentColor" />
        Пустая тренировка
      </button>

      <section className="space-y-2.5">
        <h2 className="section-title px-0.5">Мои шаблоны</h2>
        {templates.length === 0 ? (
          <div className="card text-sm text-muted text-center py-6 leading-relaxed">
            Создай свой первый шаблон (например, «Фулбоди А»), чтобы запускать тренировку в одно
            нажатие.
          </div>
        ) : (
          templates.map((tpl) => {
            const sets = tpl.items.reduce((s, it) => s + Number(it.target_sets || 0), 0);
            const shown = tpl.items.slice(0, 4);
            return (
              <div key={tpl.id} className="card space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="font-semibold text-[17px] leading-snug truncate">{tpl.name}</h3>
                    <p className="text-xs text-muted mt-0.5 tabular-nums">
                      {tpl.items.length} упр. · {sets} подходов
                    </p>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0 -mr-2 -mt-1.5">
                    <button
                      type="button"
                      onClick={() => openEditTemplate(tpl)}
                      className="w-11 h-11 rounded-xl text-muted flex items-center justify-center"
                      aria-label="Изменить шаблон"
                    >
                      <Pencil className="w-[17px] h-[17px]" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteTemplate(tpl.id)}
                      className="w-11 h-11 rounded-xl text-muted flex items-center justify-center"
                      aria-label="Удалить шаблон"
                    >
                      <Trash2 className="w-[17px] h-[17px]" />
                    </button>
                  </div>
                </div>

                {shown.length > 0 && (
                  <ul className="space-y-1.5 rounded-2xl bg-surface-2 border border-border px-3.5 py-3">
                    {shown.map((it) => (
                      <li
                        key={it.id}
                        className="flex items-center justify-between gap-3 text-[13px] leading-snug"
                      >
                        <span className="text-text-soft truncate">{exerciseName(it.exercise_id)}</span>
                        <span className="text-muted tabular-nums shrink-0">
                          {it.target_sets}×{it.target_reps}
                        </span>
                      </li>
                    ))}
                    {tpl.items.length > shown.length && (
                      <li className="text-xs text-faint">
                        и ещё {tpl.items.length - shown.length}
                      </li>
                    )}
                  </ul>
                )}

                <button
                  type="button"
                  className="btn-primary w-full"
                  onClick={() => startTemplate(tpl)}
                >
                  <Play className="w-[18px] h-[18px]" fill="currentColor" />
                  Начать
                </button>
              </div>
            );
          })
        )}
      </section>

      <section className="space-y-2.5">
        <h2 className="section-title px-0.5">Расписание по дням</h2>
        <div className="card space-y-3.5">
          <div className="-mx-2 grid grid-cols-7 gap-1">
            {[1, 2, 3, 4, 5, 6, 7].map((wd) => {
              const active = selectedDay === wd;
              const hasPlan = Boolean(scheduleMap.get(wd));
              return (
                <button
                  key={wd}
                  type="button"
                  onClick={() => setSelectedDay(wd)}
                  aria-pressed={active}
                  className={`min-h-[48px] rounded-xl border text-xs font-medium flex flex-col items-center justify-center gap-1.5 ${
                    active
                      ? 'border-accent bg-accent-soft text-text'
                      : 'border-border bg-surface-2 text-muted'
                  }`}
                >
                  <span>{WEEKDAY_SHORT[wd]}</span>
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${hasPlan ? 'bg-accent' : 'bg-surface-3'}`}
                  />
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-2.5">
            <span
              className={`text-[13px] font-semibold w-8 shrink-0 ${
                selectedDay === todayWeekday ? 'text-accent' : 'text-muted'
              }`}
            >
              {WEEKDAY_SHORT[selectedDay]}
            </span>
            <select
              className="field flex-1 min-w-0"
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
        <h2 className="section-title px-0.5">Последние тренировки</h2>
        {history.length === 0 ? (
          <p className="text-sm text-muted px-0.5">Пока нет завершённых тренировок.</p>
        ) : (
          <div className="card !p-0 divide-y divide-border overflow-hidden">
            {history.map((w) => (
              <div key={w.id} className="flex items-center justify-between gap-2 pl-4 pr-2 py-1.5">
                <button
                  type="button"
                  onClick={() => void openWorkoutDetail(w)}
                  className="min-w-0 flex-1 text-left py-1.5 min-h-[44px] flex flex-col justify-center"
                >
                  <span className="font-medium text-sm block truncate">{w.name}</span>
                  <span className="text-xs text-muted tabular-nums">
                    {formatShortDate(localDay(w.finished_at))}
                  </span>
                </button>
                <button
                  type="button"
                  className="btn-ghost shrink-0 px-2.5"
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
          <div className="sheet-panel w-full max-w-lg max-h-[90vh] flex flex-col pb-safe">
            <div className="sheet-handle" />
            <div className="flex items-center justify-between pl-5 pr-4 pt-4 pb-3">
              <h2 className="text-xl font-bold">
                {editingTemplateId ? 'Изменить шаблон' : 'Новый шаблон'}
              </h2>
              <button
                type="button"
                onClick={closeTemplateModal}
                className="icon-btn-soft"
                aria-label="Закрыть"
              >
                <X className="w-[18px] h-[18px]" />
              </button>
            </div>

            <div className="px-5 pb-5 space-y-4 overflow-y-auto">
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-muted">Название</span>
                <input
                  className="field"
                  placeholder="Например, День А — Верх"
                  value={tplName}
                  onChange={(e) => setTplName(e.target.value)}
                />
              </label>

              {tplItems.length > 0 && (
                <div className="space-y-2">
                  {tplItems.map((it, idx) => (
                    <div
                      key={`${it.exerciseId}-${idx}`}
                      className="bg-surface-2 border border-border rounded-2xl p-3 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-sm font-semibold flex-1 truncate">
                          {exerciseName(it.exerciseId)}
                        </span>
                        <div className="flex items-center shrink-0 -mr-1.5 -mt-1.5">
                          <button
                            type="button"
                            disabled={idx === 0}
                            className="w-11 h-11 rounded-xl text-muted flex items-center justify-center disabled:opacity-30"
                            onClick={() => moveTplItem(idx, -1)}
                            aria-label="Поднять выше"
                          >
                            <ChevronUp className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === tplItems.length - 1}
                            className="w-11 h-11 rounded-xl text-muted flex items-center justify-center disabled:opacity-30"
                            onClick={() => moveTplItem(idx, 1)}
                            aria-label="Опустить ниже"
                          >
                            <ChevronDown className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            className="w-11 h-11 rounded-xl text-muted flex items-center justify-center"
                            onClick={() => setTplItems((prev) => prev.filter((_, i) => i !== idx))}
                            aria-label="Убрать упражнение"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <label className="flex items-center gap-2 flex-1 min-w-0">
                          <span className="text-xs text-muted shrink-0">Подходы</span>
                          <input
                            className="field min-h-[44px] px-2 text-center tabular-nums"
                            inputMode="numeric"
                            placeholder="3"
                            value={it.setsText}
                            onChange={(e) => {
                              const cleaned = e.target.value.replace(/[^\d]/g, '').slice(0, 2);
                              setTplItems((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, setsText: cleaned } : x)),
                              );
                            }}
                          />
                        </label>
                        <label className="flex items-center gap-2 flex-1 min-w-0">
                          <span className="text-xs text-muted shrink-0">Повторы</span>
                          <input
                            className="field min-h-[44px] px-2 text-center tabular-nums"
                            inputMode="numeric"
                            placeholder="10"
                            value={it.repsText}
                            onChange={(e) => {
                              const cleaned = e.target.value.replace(/[^\d]/g, '').slice(0, 3);
                              setTplItems((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, repsText: cleaned } : x)),
                              );
                            }}
                          />
                        </label>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-2">
                <p className="text-xs font-semibold text-muted">
                  Нажми на упражнение, чтобы добавить
                </p>
                <input
                  className="field !min-h-[44px]"
                  placeholder="Поиск упражнения..."
                  value={tplSearch}
                  onChange={(e) => setTplSearch(e.target.value)}
                />
                <div className="max-h-52 overflow-y-auto space-y-1.5 rounded-2xl bg-surface-2 border border-border p-1.5">
                  {exercises
                    .filter((ex) =>
                      ex.name.toLowerCase().includes(tplSearch.trim().toLowerCase()),
                    )
                    .map((ex) => (
                    <button
                      key={ex.id}
                      type="button"
                      className="w-full text-left rounded-xl px-3 py-2.5 min-h-[44px] flex items-center justify-between gap-2 text-sm hover:bg-surface-3 transition-colors"
                      onClick={() =>
                        setTplItems((prev) => [...prev, { exerciseId: ex.id, setsText: '3', repsText: '10' }])
                      }
                    >
                      <span className="truncate">{ex.name}</span>
                      <span className="text-xs text-muted shrink-0">{ex.muscle_group}</span>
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

      {detailWorkout && (() => {
        const durMin = Math.max(
          0,
          Math.round((Date.parse(detailWorkout.finished_at) - Date.parse(detailWorkout.started_at)) / 60_000),
        );
        const totalVol = Math.round(
          detailSets.reduce((sum, s) => sum + Number(s.weight) * Number(s.reps), 0),
        );
        const groups: Array<{ exId: string; sets: Array<Pick<WorkoutSet, 'exercise_id' | 'set_number' | 'weight' | 'reps'>> }> = [];
        const byEx = new Map<string, Array<Pick<WorkoutSet, 'exercise_id' | 'set_number' | 'weight' | 'reps'>>>();
        for (const s of detailSets) {
          if (!byEx.has(s.exercise_id)) {
            const arr: Array<Pick<WorkoutSet, 'exercise_id' | 'set_number' | 'weight' | 'reps'>> = [];
            byEx.set(s.exercise_id, arr);
            groups.push({ exId: s.exercise_id, sets: arr });
          }
          byEx.get(s.exercise_id)!.push(s);
        }
        return (
          <div
            className="sheet-backdrop fixed inset-0 z-50 flex items-end justify-center"
            onClick={(e) => {
              if (e.target === e.currentTarget) setDetailWorkout(null);
            }}
          >
            <div className="sheet-panel w-full max-w-lg max-h-[86vh] flex flex-col pb-safe">
              <div className="sheet-handle" />
              <div className="flex items-start justify-between gap-3 pl-5 pr-4 pt-4 pb-3">
                <div className="min-w-0">
                  <p className="text-xs text-muted tabular-nums">
                    {formatShortDate(localDay(detailWorkout.finished_at))}
                    {durMin > 0 ? ` · ${durMin} мин` : ''}
                    {totalVol > 0 ? ` · ${fmtNum(totalVol)} кг` : ''}
                  </p>
                  <h2 className="text-xl font-bold leading-tight mt-0.5 truncate">
                    {detailWorkout.name}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailWorkout(null)}
                  className="icon-btn-soft shrink-0"
                  aria-label="Закрыть"
                >
                  <X className="w-[18px] h-[18px]" />
                </button>
              </div>
              <div className="px-5 pb-5 space-y-3 overflow-y-auto">
                {detailLoading ? (
                  <p className="text-sm text-muted py-4 text-center">Загружаю подходы...</p>
                ) : groups.length === 0 ? (
                  <p className="text-sm text-muted py-4 text-center">Подходы не найдены.</p>
                ) : (
                  <div className="space-y-2.5">
                    {groups.map((g) => (
                      <div key={g.exId} className="bg-surface-2 border border-border rounded-2xl p-3.5 space-y-1.5">
                        <div className="text-sm font-semibold">{exerciseName(g.exId)}</div>
                        <div className="flex flex-wrap gap-1.5 tabular-nums">
                          {g.sets.map((s, i) => (
                            <span key={i} className="pill bg-surface border border-border text-text-soft">
                              {fmtNum(Number(s.weight))}×{s.reps}
                            </span>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    className="btn-secondary flex-1 !text-danger"
                    disabled={deletingWorkoutId === detailWorkout.id}
                    onClick={() => void deleteWorkout(detailWorkout)}
                  >
                    <Trash2 className="w-4 h-4" /> Удалить
                  </button>
                  <button
                    type="button"
                    className="btn-primary flex-[1.6]"
                    onClick={() => {
                      const target = detailWorkout;
                      setDetailWorkout(null);
                      void repeatWorkout(target);
                    }}
                  >
                    <Repeat className="w-4 h-4" /> Повторить
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
