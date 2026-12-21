import { Play, Plus, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import { formatShortDate } from '../lib/dates';
import { safeUUID } from '../lib/numbers';
import { loadActiveDraft } from '../lib/offlineQueue';
import { supabase } from '../lib/supabase';
import type {
  ActiveWorkoutDraft,
  Exercise,
  Workout,
  WorkoutTemplate,
  WorkoutTemplateItem,
} from '../types/database';
import { ActiveWorkoutView } from './ActiveWorkoutView';

interface TemplateWithItems extends WorkoutTemplate {
  items: WorkoutTemplateItem[];
}

export function GymPage() {
  const { user, showToast } = useApp();

  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [templates, setTemplates] = useState<TemplateWithItems[]>([]);
  const [history, setHistory] = useState<Workout[]>([]);
  const [activeDraft, setActiveDraft] = useState<ActiveWorkoutDraft | null>(() => loadActiveDraft());

  // Конструктор шаблона
  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [tplName, setTplName] = useState('');
  const [tplItems, setTplItems] = useState<Array<{ exerciseId: string; sets: number }>>([]);
  const [savingTpl, setSavingTpl] = useState(false);

  const loadGymData = useCallback(async () => {
    if (!user) return;
    const [exRes, tplRes, itemRes, wRes] = await Promise.all([
      supabase.from('exercises').select('*').eq('user_id', user.id).order('name'),
      supabase.from('workout_templates').select('*').eq('user_id', user.id).order('sort_order'),
      supabase.from('workout_template_items').select('*').eq('user_id', user.id).order('sort_order'),
      supabase
        .from('workouts')
        .select('*')
        .eq('user_id', user.id)
        .order('finished_at', { ascending: false })
        .limit(12),
    ]);

    if (exRes.data) setExercises(exRes.data as Exercise[]);
    if (wRes.data) setHistory(wRes.data as Workout[]);

    const tpls = (tplRes.data ?? []) as WorkoutTemplate[];
    const items = (itemRes.data ?? []) as WorkoutTemplateItem[];
    setTemplates(
      tpls.map((t) => ({
        ...t,
        items: items.filter((it) => it.template_id === t.id),
      })),
    );
  }, [user]);

  useEffect(() => {
    void loadGymData();
  }, [loadGymData]);

  const exerciseName = (id: string) => exercises.find((e) => e.id === id)?.name ?? 'Упражнение';

  const startTemplate = (tpl: TemplateWithItems) => {
    const draft: ActiveWorkoutDraft = {
      id: safeUUID(),
      templateId: tpl.id,
      name: tpl.name,
      startedAt: new Date().toISOString(),
      exercises: tpl.items.map((it) => ({
        exerciseId: it.exercise_id,
        name: exerciseName(it.exercise_id),
        sets: Array.from({ length: it.target_sets }, () => ({
          id: safeUUID(),
          weight: '',
          reps: '',
          completed: false,
        })),
      })),
    };
    setActiveDraft(draft);
  };

  const startEmpty = () => {
    setActiveDraft({
      id: safeUUID(),
      templateId: null,
      name: 'Тренировка',
      startedAt: new Date().toISOString(),
      exercises: [],
    });
  };

  const deleteTemplate = async (id: string) => {
    if (!window.confirm('Удалить этот шаблон?')) return;
    await supabase.from('workout_templates').delete().eq('id', id);
    showToast('Шаблон удалён', 'info');
    void loadGymData();
  };

  const saveTemplate = async () => {
    if (!user) return;
    if (!tplName.trim() || tplItems.length === 0) {
      showToast('Укажи название и добавь хотя бы 1 упражнение', 'info');
      return;
    }
    setSavingTpl(true);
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
      setSavingTpl(false);
      showToast('Не удалось создать шаблон', 'error');
      return;
    }

    await supabase.from('workout_template_items').insert(
      tplItems.map((it, idx) => ({
        user_id: user.id,
        template_id: tpl.id,
        exercise_id: it.exerciseId,
        sort_order: idx,
        target_sets: it.sets,
        target_reps: 10,
      })),
    );

    setSavingTpl(false);
    setShowTemplateModal(false);
    setTplName('');
    setTplItems([]);
    showToast('Шаблон создан', 'ok');
    void loadGymData();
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
    <div className="max-w-lg mx-auto px-4 pt-4 pb-nav-safe pt-safe space-y-4">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Зал</h1>
        <button
          type="button"
          className="btn-secondary min-h-[42px] px-3 text-sm"
          onClick={() => setShowTemplateModal(true)}
        >
          <Plus className="w-4 h-4" /> Шаблон
        </button>
      </header>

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
                    {tpl.items.map((it) => exerciseName(it.exercise_id)).join(' · ')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void deleteTemplate(tpl.id)}
                  className="w-9 h-9 rounded-lg text-muted flex items-center justify-center"
                  aria-label="Удалить шаблон"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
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
        <h2 className="text-sm font-medium text-muted">Последние тренировки</h2>
        {history.length === 0 ? (
          <p className="text-sm text-muted">Пока нет завершённых тренировок.</p>
        ) : (
          <div className="space-y-2">
            {history.map((w) => (
              <div key={w.id} className="card py-3 flex items-center justify-between">
                <span className="font-medium text-sm">{w.name}</span>
                <span className="text-xs text-muted tabular-nums">
                  {formatShortDate(w.finished_at.slice(0, 10))}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {showTemplateModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-end justify-center">
          <div className="w-full max-w-lg bg-surface border-t border-border rounded-t-3xl max-h-[88vh] flex flex-col pb-safe">
            <div className="flex items-center justify-between p-4 border-b border-border">
              <h2 className="font-semibold">Новый шаблон</h2>
              <button
                type="button"
                className="w-9 h-9 rounded-lg bg-surface-2 flex items-center justify-center text-muted"
                onClick={() => setShowTemplateModal(false)}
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
                          className="field min-h-[38px] w-14 px-1 text-center tabular-nums"
                          inputMode="numeric"
                          value={String(it.sets)}
                          onChange={(e) => {
                            const val = Math.max(1, Math.min(20, Number(e.target.value) || 1));
                            setTplItems((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, sets: val } : x)),
                            );
                          }}
                        />
                        <button
                          type="button"
                          className="w-9 h-9 rounded-lg text-muted flex items-center justify-center"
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
                      onClick={() => setTplItems((prev) => [...prev, { exerciseId: ex.id, sets: 3 }])}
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
                {savingTpl ? 'Сохраняю...' : 'Сохранить шаблон'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
