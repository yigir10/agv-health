import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { parseNum, safeUUID } from '../lib/numbers';
import {
  clearActiveDraft,
  enqueueWorkout,
  getQueuedWorkouts,
  saveActiveDraft,
} from '../lib/offlineQueue';
import { supabase } from '../lib/supabase';
import type { ActiveWorkoutDraft, Exercise } from '../types/database';

function playRestBeep(ctxRef: { current: AudioContext | null }): void {
  try {
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!ctxRef.current) ctxRef.current = new AudioCtx();
    const ctx = ctxRef.current;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const now = ctx.currentTime;
    // Двойной мягкий сигнал (работает и на iPhone, где нет вибрации)
    for (let i = 0; i < 2; i += 1) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(i === 0 ? 880 : 1046.5, now + i * 0.22);
      gain.gain.setValueAtTime(0.001, now + i * 0.22);
      gain.gain.exponentialRampToValueAtTime(0.18, now + i * 0.22 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.22 + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.22);
      osc.stop(now + i * 0.22 + 0.2);
    }
  } catch {
    // звук недоступен — остаётся тост и вибрация
  }
}

function formatDuration(startedAt: string, nowMs: number): string {
  const startMs = Date.parse(startedAt);
  if (!Number.isFinite(startMs)) return '0:00';
  const totalSec = Math.max(0, Math.floor((nowMs - startMs) / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

interface LastSetHint {
  weight: number;
  reps: number;
}

interface ActiveWorkoutViewProps {
  initialDraft: ActiveWorkoutDraft;
  exercises: Exercise[];
  onClose: () => void;
  onFinished: () => void;
}

export function ActiveWorkoutView({
  initialDraft,
  exercises,
  onClose,
  onFinished,
}: ActiveWorkoutViewProps) {
  const { user, profile, showToast, syncNow, isOnline } = useApp();
  const [draft, setDraft] = useState<ActiveWorkoutDraft>(initialDraft);
  const [hints, setHints] = useState<Record<string, LastSetHint[]>>({});
  const [showPicker, setShowPicker] = useState(false);
  const [pickerSearch, setPickerSearch] = useState('');
  const [finishing, setFinishing] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleInput, setTitleInput] = useState(initialDraft.name);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const audioCtxRef = useRef<AudioContext | null>(null);
  const loadingHintIdsRef = useRef<Set<string>>(new Set());

  // Таймер отдыха
  const defaultRest = profile?.rest_seconds ?? 90;
  const [restEndsAt, setRestEndsAt] = useState<number | null>(null);
  const [restLeft, setRestLeft] = useState<number | null>(null);
  const [restTotal, setRestTotal] = useState(0);

  const unlockAudio = () => {
    try {
      const AudioCtx =
        window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current) audioCtxRef.current = new AudioCtx();
      if (audioCtxRef.current.state === 'suspended') {
        void audioCtxRef.current.resume();
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    saveActiveDraft(draft);
  }, [draft]);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    return () => {
      try {
        void audioCtxRef.current?.close();
      } catch {
        // ignore
      }
      audioCtxRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (restEndsAt === null) {
      setRestLeft(null);
      return;
    }
    let finished = false;
    const tick = () => {
      const left = Math.max(0, Math.ceil((restEndsAt - Date.now()) / 1000));
      setRestLeft(left);
      if (left <= 0 && !finished) {
        finished = true;
        playRestBeep(audioCtxRef);
        if (typeof navigator.vibrate === 'function') {
          navigator.vibrate([120, 60, 120]);
        }
        setRestEndsAt(null);
        setRestLeft(null);
        setRestTotal(0);
        showToast('Отдых окончен', 'info');
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [restEndsAt, showToast]);

  // Загружаем подсказки «прошлый раз» для каждого упражнения в тренировке.
  // При ошибке сети не сохраняем пустой список, чтобы повторить загрузку позже.
  useEffect(() => {
    if (!user || !isOnline || !navigator.onLine) return;
    const ids = Array.from(new Set(draft.exercises.map((e) => e.exerciseId)));
    const missingIds = ids.filter(
      (id) => hints[id] === undefined && !loadingHintIdsRef.current.has(id),
    );
    if (missingIds.length === 0) return;

    missingIds.forEach((id) => loadingHintIdsRef.current.add(id));

    const loadHints = async () => {
      const next: Record<string, LastSetHint[]> = {};
      await Promise.all(
        missingIds.map(async (exId) => {
          try {
            const { data, error } = await supabase
              .from('workout_sets')
              .select('workout_id, set_number, weight, reps, created_at')
              .eq('user_id', user.id)
              .eq('exercise_id', exId)
              .eq('completed', true)
              .order('created_at', { ascending: false })
              .limit(20);

            if (error || !data) return;
            if (data.length === 0) {
              next[exId] = [];
              return;
            }
            const lastWorkoutId = data[0].workout_id;
            next[exId] = data
              .filter((s) => s.workout_id === lastWorkoutId)
              .sort((a, b) => a.set_number - b.set_number)
              .map((s) => ({ weight: Number(s.weight), reps: Number(s.reps) }));
          } finally {
            loadingHintIdsRef.current.delete(exId);
          }
        }),
      );
      if (Object.keys(next).length > 0) {
        setHints((prev) => ({ ...prev, ...next }));
      }
    };

    void loadHints();
  }, [user, draft.exercises, hints, isOnline]);

  const updateSet = (
    exIdx: number,
    setIdx: number,
    patch: { weight?: string; reps?: string; completed?: boolean; completedAt?: string },
  ) => {
    setDraft((prev) => ({
      ...prev,
      exercises: prev.exercises.map((ex, i) =>
        i !== exIdx
          ? ex
          : {
              ...ex,
              sets: ex.sets.map((s, j) => (j !== setIdx ? s : { ...s, ...patch })),
            },
      ),
    }));
  };

  const toggleComplete = (exIdx: number, setIdx: number) => {
    const current = draft.exercises[exIdx].sets[setIdx];
    const nextDone = !current.completed;
    updateSet(
      exIdx,
      setIdx,
      nextDone
        ? { completed: true, completedAt: new Date().toISOString() }
        : { completed: false, completedAt: undefined },
    );
    if (nextDone) {
      unlockAudio();
      setRestTotal(defaultRest);
      setRestEndsAt(Date.now() + defaultRest * 1000);
      if (typeof navigator.vibrate === 'function') {
        navigator.vibrate(25);
      }
    }
  };

  const addSet = (exIdx: number) => {
    setDraft((prev) => ({
      ...prev,
      exercises: prev.exercises.map((ex, i) => {
        if (i !== exIdx) return ex;
        const last = ex.sets[ex.sets.length - 1];
        return {
          ...ex,
          sets: [
            ...ex.sets,
            {
              id: safeUUID(),
              weight: last?.weight ?? '',
              reps: last?.reps ?? '',
              completed: false,
            },
          ],
        };
      }),
    }));
  };

  const removeSet = (exIdx: number, setIdx: number) => {
    const target = draft.exercises[exIdx]?.sets[setIdx];
    if (!target) return;
    if (target.completed || target.weight.trim() !== '' || target.reps.trim() !== '') {
      if (!window.confirm('Удалить подход?')) return;
    }
    setDraft((prev) => ({
      ...prev,
      exercises: prev.exercises.map((ex, i) =>
        i !== exIdx ? ex : { ...ex, sets: ex.sets.filter((_, j) => j !== setIdx) },
      ),
    }));
  };

  const addExercise = (ex: Exercise) => {
    setDraft((prev) => ({
      ...prev,
      exercises: [
        ...prev.exercises,
        {
          exerciseId: ex.id,
          name: ex.name,
          sets: [
            { id: safeUUID(), weight: '', reps: '', completed: false },
            { id: safeUUID(), weight: '', reps: '', completed: false },
            { id: safeUUID(), weight: '', reps: '', completed: false },
          ],
        },
      ],
    }));
    setShowPicker(false);
    setPickerSearch('');
  };

  const removeExercise = (exIdx: number) => {
    const ex = draft.exercises[exIdx];
    if (!ex) return;
    const hasProgress = ex.sets.some(
      (s) => s.completed || s.weight.trim() !== '' || s.reps.trim() !== '',
    );
    if (hasProgress && !window.confirm(`Убрать упражнение «${ex.name}» из тренировки?`)) {
      return;
    }
    setDraft((prev) => ({
      ...prev,
      exercises: prev.exercises.filter((_, i) => i !== exIdx),
    }));
  };

  const commitTitle = () => {
    const clean = titleInput.trim().slice(0, 80);
    if (clean) {
      setDraft((prev) => ({ ...prev, name: clean }));
    } else {
      setTitleInput(draft.name);
    }
    setEditingTitle(false);
  };

  const finishWorkout = async () => {
    if (!user) return;
    const allChecked = draft.exercises.flatMap((ex) =>
      ex.sets.map((s, idx) => ({
        id: s.id,
        user_id: user.id,
        workout_id: draft.id,
        exercise_id: ex.exerciseId,
        set_number: idx + 1,
        weight: parseNum(s.weight),
        reps: Math.round(parseNum(s.reps)),
        completed: s.completed,
        created_at: s.completedAt ?? new Date().toISOString(),
      })),
    );
    const completedSets = allChecked.filter((s) => s.completed && s.reps > 0);
    const droppedCheckedCount = allChecked.filter((s) => s.completed && s.reps <= 0).length;

    if (droppedCheckedCount > 0 && completedSets.length > 0) {
      if (
        !window.confirm(
          `У ${droppedCheckedCount} отмеченных подходов не указаны повторы — они не попадут в историю. Завершить без них?`,
        )
      ) {
        return;
      }
    }

    if (completedSets.length === 0) {
      const msg =
        droppedCheckedCount > 0
          ? `У всех отмеченных подходов (${droppedCheckedCount}) не указаны повторы. Завершить без сохранения?`
          : 'Нет ни одного отмеченного подхода. Завершить без сохранения?';
      if (!window.confirm(msg)) {
        return;
      }
      clearActiveDraft(user.id);
      onFinished();
      return;
    }

    setFinishing(true);
    enqueueWorkout({
      id: draft.id,
      user_id: user.id,
      template_id: draft.templateId,
      name: draft.name,
      started_at: draft.startedAt,
      finished_at: new Date().toISOString(),
      sets: completedSets,
    });
    clearActiveDraft(user.id);
    await syncNow();
    const stillQueued = getQueuedWorkouts(user.id).some((w) => w.id === draft.id);
    setFinishing(false);
    showToast(
      stillQueued ? 'Тренировка в очереди, отправим позже' : 'Тренировка сохранена',
      stillQueued ? 'info' : 'ok',
    );
    onFinished();
  };

  const cancelWorkout = () => {
    if (window.confirm('Отменить текущую тренировку? Данные не сохранятся.')) {
      clearActiveDraft(user?.id);
      onClose();
    }
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  const filteredExercises = exercises.filter((e) =>
    e.name.toLowerCase().includes(pickerSearch.trim().toLowerCase()),
  );

  const totalSets = draft.exercises.reduce((acc, ex) => acc + ex.sets.length, 0);
  const doneSets = draft.exercises.reduce(
    (acc, ex) => acc + ex.sets.filter((s) => s.completed).length,
    0,
  );
  const workoutPct = totalSets > 0 ? Math.round((doneSets / totalSets) * 100) : 0;
  const restPct =
    restTotal > 0 && restLeft !== null
      ? Math.max(0, Math.min(100, (restLeft / restTotal) * 100))
      : 0;

  return (
    <div className="screen-enter fixed inset-0 z-50 bg-bg flex flex-col pt-safe">
      <header className="px-4 py-3 flex items-center justify-between gap-2">
        <button type="button" onClick={cancelWorkout} className="icon-btn" aria-label="Отменить">
          <X className="w-5 h-5" />
        </button>
        {editingTitle ? (
          <input
            className="field !min-h-[44px] flex-1 min-w-0 text-center font-bold"
            value={titleInput}
            maxLength={80}
            autoFocus
            aria-label="Название тренировки"
            onChange={(e) => setTitleInput(e.target.value)}
            onBlur={commitTitle}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitTitle();
              if (e.key === 'Escape') {
                setTitleInput(draft.name);
                setEditingTitle(false);
              }
            }}
          />
        ) : (
          <button
            type="button"
            onClick={() => {
              setTitleInput(draft.name);
              setEditingTitle(true);
            }}
            className="flex-1 min-w-0 min-h-[44px] flex flex-col items-center justify-center rounded-xl px-2 hover:bg-surface-2"
            aria-label="Переименовать тренировку"
          >
            <span className="font-bold text-[16px] leading-tight truncate max-w-full inline-flex items-center gap-1.5">
              <span className="truncate">{draft.name}</span>
              <Pencil className="w-3.5 h-3.5 text-muted shrink-0" />
            </span>
            <span className="text-[11px] font-medium text-muted tabular-nums leading-none mt-0.5">
              {formatDuration(draft.startedAt, nowMs)}
            </span>
          </button>
        )}
        <button
          type="button"
          disabled={finishing}
          onClick={() => void finishWorkout()}
          className="btn-primary min-h-[44px] px-5 shrink-0"
        >
          {finishing ? '...' : 'Готово'}
        </button>
      </header>

      <div className="px-5 pt-1 pb-3 space-y-2 border-b border-border">
        <div className="flex justify-between text-xs text-muted tabular-nums">
          <span>Выполнено подходов</span>
          <span className="font-semibold text-text-soft">
            {doneSets} / {totalSets}
          </span>
        </div>
        <div className="h-1.5 rounded-full bg-surface-2 overflow-hidden">
          <div className="bar-fill h-full bg-accent" style={{ width: `${workoutPct}%` }} />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 pb-36 space-y-4">
        {draft.exercises.map((ex, exIdx) => {
          const exHints = hints[ex.exerciseId] ?? [];
          return (
            <div key={`${ex.exerciseId}-${exIdx}`} className="card space-y-3">
              <div className="flex items-center justify-between gap-2 -mr-2 -mt-1">
                <h2 className="font-semibold text-[17px] leading-snug">{ex.name}</h2>
                <button
                  type="button"
                  onClick={() => removeExercise(exIdx)}
                  className="w-11 h-11 rounded-xl text-muted flex items-center justify-center shrink-0"
                  aria-label="Убрать упражнение"
                >
                  <Trash2 className="w-[17px] h-[17px]" />
                </button>
              </div>

              <div className="grid grid-cols-[44px_1fr_60px_60px_48px] gap-1.5 text-[11px] font-medium text-muted px-1">
                <span>#</span>
                <span>Прошлый раз</span>
                <span className="text-center">кг</span>
                <span className="text-center">повт.</span>
                <span />
              </div>

              <div className="space-y-2">
                {ex.sets.map((set, setIdx) => {
                  const prev = exHints[setIdx];
                  return (
                    <div
                      key={set.id}
                      className={`grid grid-cols-[44px_1fr_60px_60px_48px] gap-1.5 items-center rounded-xl p-1 transition-colors ${
                        set.completed ? 'bg-accent-soft' : ''
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => removeSet(exIdx, setIdx)}
                        className="text-xs font-semibold text-muted tabular-nums h-11 flex items-center justify-center"
                        title="Удалить подход"
                      >
                        {setIdx + 1}
                      </button>
                      <span className="text-xs text-muted tabular-nums truncate">
                        {prev ? `${prev.weight}×${prev.reps}` : '—'}
                      </span>
                      <input
                        className="field min-h-[44px] px-1 text-center tabular-nums"
                        inputMode="decimal"
                        placeholder={prev ? String(prev.weight) : '0'}
                        value={set.weight}
                        onChange={(e) => updateSet(exIdx, setIdx, { weight: e.target.value })}
                      />
                      <input
                        className="field min-h-[44px] px-1 text-center tabular-nums"
                        inputMode="numeric"
                        placeholder={prev ? String(prev.reps) : '0'}
                        value={set.reps}
                        onChange={(e) => updateSet(exIdx, setIdx, { reps: e.target.value })}
                      />
                      <button
                        type="button"
                        onClick={() => toggleComplete(exIdx, setIdx)}
                        className={`w-12 h-11 rounded-xl flex items-center justify-center border transition-colors ${
                          set.completed
                            ? 'bg-accent text-accent-fg border-accent'
                            : 'bg-surface-2 text-muted border-border'
                        }`}
                        aria-label="Выполнить подход"
                      >
                        <Check className="w-5 h-5" strokeWidth={2.5} />
                      </button>
                    </div>
                  );
                })}
              </div>

              <button
                type="button"
                className="btn-secondary w-full text-sm"
                onClick={() => addSet(exIdx)}
              >
                <Plus className="w-4 h-4" /> Подход
              </button>
            </div>
          );
        })}

        <button
          type="button"
          className="btn-secondary w-full"
          onClick={() => setShowPicker(true)}
        >
          <Plus className="w-4 h-4" /> Добавить упражнение
        </button>
      </div>

      {/* Плавающий таймер отдыха */}
      {restEndsAt !== null && restLeft !== null && (
        <div className="fixed bottom-4 inset-x-4 z-50 max-w-lg mx-auto pb-safe">
          <div
            className="rounded-[24px] px-4 pt-3 pb-3 space-y-2.5 border"
            style={{
              background: 'rgba(19, 20, 23, 0.94)',
              borderColor: 'var(--accent)',
              boxShadow: 'var(--shadow-float)',
              backdropFilter: 'blur(20px)',
              WebkitBackdropFilter: 'blur(20px)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                  Отдых
                </div>
                <div className="text-[26px] leading-none font-bold tabular-nums mt-1">
                  {formatTimer(restLeft)}
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  className="btn-secondary min-h-[44px] px-3 text-sm tabular-nums"
                  onClick={() => setRestEndsAt((prev) => (prev === null ? null : prev - 15000))}
                >
                  −15с
                </button>
                <button
                  type="button"
                  className="btn-secondary min-h-[44px] px-3 text-sm tabular-nums"
                  onClick={() => {
                    unlockAudio();
                    setRestTotal((t) => t + 15);
                    setRestEndsAt((prev) =>
                      prev === null ? Date.now() + 15000 : prev + 15000,
                    );
                  }}
                >
                  +15с
                </button>
                <button
                  type="button"
                  className="btn-primary min-h-[44px] px-3 text-sm"
                  onClick={() => {
                    setRestEndsAt(null);
                    setRestLeft(null);
                    setRestTotal(0);
                  }}
                >
                  Пропустить
                </button>
              </div>
            </div>
            <div className="h-1.5 rounded-full bg-surface-3 overflow-hidden">
              <div className="bar-fill h-full bg-accent" style={{ width: `${restPct}%` }} />
            </div>
          </div>
        </div>
      )}

      {/* Выбор упражнения */}
      {showPicker && (
        <div className="sheet-backdrop fixed inset-0 z-50 flex items-end justify-center">
          <div className="sheet-panel w-full max-w-lg max-h-[84vh] flex flex-col pb-safe">
            <div className="sheet-handle" />
            <div className="flex items-center justify-between pl-5 pr-4 pt-4 pb-2">
              <h2 className="text-xl font-bold">Выбрать упражнение</h2>
              <button
                type="button"
                className="icon-btn-soft"
                onClick={() => setShowPicker(false)}
                aria-label="Закрыть"
              >
                <X className="w-[18px] h-[18px]" />
              </button>
            </div>
            <div className="px-5 pb-5 pt-2 space-y-3 overflow-y-auto">
              <input
                className="field"
                placeholder="Поиск упражнения"
                value={pickerSearch}
                onChange={(e) => setPickerSearch(e.target.value)}
              />
              <div className="space-y-1.5">
                {filteredExercises.map((ex) => (
                  <button
                    key={ex.id}
                    type="button"
                    className="w-full text-left bg-surface-2 border border-border rounded-2xl px-3.5 py-3 min-h-[48px] flex items-center justify-between gap-2"
                    onClick={() => addExercise(ex)}
                  >
                    <span className="font-medium text-sm truncate">{ex.name}</span>
                    <span className="text-xs text-muted shrink-0">{ex.muscle_group}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
