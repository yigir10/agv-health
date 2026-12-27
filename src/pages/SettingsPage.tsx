import { ArrowLeft, ChevronDown, Download, LogOut, Plus, Trash2, Upload, X } from 'lucide-react';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useApp } from '../context/AppContext';
import {
  checkAiKey,
  deleteAiKey,
  loadAiSettingsStatus,
  saveAiKey,
  saveAiSettings,
  type AiProvider,
  type AiSettingsStatus,
} from '../lib/aiFood';
import { exportAllDataJSON, exportWeightAndFoodCSV, importAllDataJSON } from '../lib/exportData';
import { parseNum, round1 } from '../lib/numbers';
import { deleteAllUserData } from '../lib/resetData';
import { cachedFetch } from '../lib/offlineCache';
import {
  currentTimezone,
  disablePush,
  enablePush,
  hasPushSubscription,
  isPushSupported,
  notificationPermission,
} from '../lib/push';
import { supabase } from '../lib/supabase';
import { THEME_OPTIONS } from '../lib/theme';
import type { AccentTheme, Exercise, FoodItem } from '../types/database';

interface SettingsPageProps {
  onBack: () => void;
}

const AI_PROVIDER_LABELS: Record<AiProvider, string> = {
  gemini: 'Google Gemini',
  openai: 'OpenAI',
  anthropic: 'Anthropic (Claude)',
};

const AI_DEFAULT_MODELS: Record<AiProvider, string> = {
  gemini: 'gemini-3.5-flash-lite',
  openai: 'gpt-6-luna',
  anthropic: 'claude-haiku-5-5',
};

type SectionId =
  | 'profile'
  | 'reminders'
  | 'theme'
  | 'goals'
  | 'ai'
  | 'exercises'
  | 'foods'
  | 'backup'
  | 'reset';

interface SettingsSectionProps {
  id: SectionId;
  title: string;
  open: boolean;
  onToggle: (id: SectionId) => void;
  children: ReactNode;
}

function SettingsSection({ id, title, open, onToggle, children }: SettingsSectionProps) {
  return (
    <section
      className={`rounded-[22px] border overflow-hidden transition-colors ${
        open ? 'border-border-strong' : 'border-border'
      }`}
      style={{
        backgroundColor: 'var(--surface)',
        backgroundImage: 'linear-gradient(180deg, var(--surface-sheen), transparent 52%)',
        boxShadow: 'var(--shadow-card)',
      }}
    >
      <button
        type="button"
        onClick={() => onToggle(id)}
        aria-expanded={open}
        aria-controls={`settings-section-${id}`}
        className="w-full min-h-[56px] pl-4 pr-3 py-3 flex items-center justify-between gap-3 text-left"
      >
        <span className="text-[15px] font-semibold">{title}</span>
        <span
          className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 transition-colors ${
            open ? 'bg-accent text-accent-fg' : 'bg-surface-2 text-muted'
          }`}
        >
          <ChevronDown
            className={`w-4 h-4 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
            strokeWidth={2.4}
          />
        </span>
      </button>
      {open && (
        <div
          id={`settings-section-${id}`}
          className="px-4 pb-4 pt-3.5 space-y-3 border-t border-border"
        >
          {children}
        </div>
      )}
    </section>
  );
}

export function SettingsPage({ onBack }: SettingsPageProps) {
  const { user, profile, updateProfile, signOut, showToast, refreshProfile, dataVersion } = useApp();

  const [kcal, setKcal] = useState(String(profile?.kcal_goal ?? 2200));
  const [fat, setFat] = useState(String(profile?.fat_goal ?? 70));
  const [rest, setRest] = useState(String(profile?.rest_seconds ?? 90));
  const [proteinPerKg, setProteinPerKg] = useState(String(profile?.protein_per_kg ?? 2));
  const [carbsPerKg, setCarbsPerKg] = useState(String(profile?.carbs_per_kg ?? 3));
  const [saving, setSaving] = useState(false);

  const [name, setName] = useState(profile?.display_name ?? '');
  const [sex, setSex] = useState<'male' | 'female' | ''>(profile?.sex ?? '');
  const [age, setAge] = useState(profile?.age != null ? String(profile.age) : '');
  const [height, setHeight] = useState(profile?.height_cm != null ? String(profile.height_cm) : '');
  const [goal, setGoal] = useState<'lose' | 'maintain' | 'gain' | ''>(profile?.goal ?? '');
  const [targetWeight, setTargetWeight] = useState(
    profile?.target_weight_kg != null ? String(profile.target_weight_kg) : '',
  );
  const [savingProfile, setSavingProfile] = useState(false);

  const [remWorkout, setRemWorkout] = useState(
    profile?.reminder_workout_time ? profile.reminder_workout_time.slice(0, 5) : '',
  );
  const [remWeigh, setRemWeigh] = useState(
    profile?.reminder_weigh_time ? profile.reminder_weigh_time.slice(0, 5) : '',
  );
  const [savingReminders, setSavingReminders] = useState(false);
  const [pushSupported] = useState(() => isPushSupported());
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);

  useEffect(() => {
    if (!profile) return;
    setName(profile.display_name ?? '');
    setSex(profile.sex ?? '');
    setAge(profile.age != null ? String(profile.age) : '');
    setHeight(profile.height_cm != null ? String(profile.height_cm) : '');
    setGoal(profile.goal ?? '');
    setTargetWeight(profile.target_weight_kg != null ? String(profile.target_weight_kg) : '');
    setRemWorkout(profile.reminder_workout_time ? profile.reminder_workout_time.slice(0, 5) : '');
    setRemWeigh(profile.reminder_weigh_time ? profile.reminder_weigh_time.slice(0, 5) : '');
    setKcal(String(profile.kcal_goal ?? 2200));
    setFat(String(profile.fat_goal ?? 70));
    setRest(String(profile.rest_seconds ?? 90));
    setProteinPerKg(String(profile.protein_per_kg ?? 2));
    setCarbsPerKg(String(profile.carbs_per_kg ?? 3));
  }, [profile?.updated_at]);

  useEffect(() => {
    if (!user || !pushSupported) return;
    let cancelled = false;
    void hasPushSubscription().then((subscribed) => {
      if (!cancelled) setPushSubscribed(subscribed);
    });
    return () => {
      cancelled = true;
    };
  }, [user, pushSupported, dataVersion]);

  const proteinGoal = profile?.protein_goal ?? 150;
  const carbsGoal = profile?.carbs_goal ?? 240;

  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [newExName, setNewExName] = useState('');
  const [newExGroup, setNewExGroup] = useState('Общее');
  const [foods, setFoods] = useState<FoodItem[]>([]);

  const [aiStatus, setAiStatus] = useState<AiSettingsStatus | null>(null);
  const [aiProvider, setAiProvider] = useState<AiProvider>('gemini');
  const [aiModel, setAiModel] = useState('');
  const [aiApiKey, setAiApiKey] = useState('');
  const [aiLoading, setAiLoading] = useState(true);
  const [aiSaving, setAiSaving] = useState(false);
  const [aiChecking, setAiChecking] = useState(false);
  const [aiDeletingKey, setAiDeletingKey] = useState(false);
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState<'json' | 'csv' | null>(null);
  const [addingExercise, setAddingExercise] = useState(false);
  const [deletingExerciseId, setDeletingExerciseId] = useState<string | null>(null);
  const [resetting, setResetting] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [deletingFoodId, setDeletingFoodId] = useState<string | null>(null);
  const [openSection, setOpenSection] = useState<SectionId | null>(null);
  const toggleSection = (id: SectionId) =>
    setOpenSection((prev) => (prev === id ? null : id));

  const loadRefs = useCallback(async () => {
    if (!user) return;
    const [exRes, foodRes] = await Promise.all([
      cachedFetch<Exercise[]>(user.id, 'settings_exercises', () =>
        supabase.from('exercises').select('*').eq('user_id', user.id).order('name'),
      ),
      cachedFetch<FoodItem[]>(user.id, 'settings_foods', () =>
        supabase.from('foods').select('*').eq('user_id', user.id).order('name').limit(100),
      ),
    ]);
    if (exRes.data) setExercises(exRes.data);
    if (foodRes.data) setFoods(foodRes.data);
  }, [user]);

  useEffect(() => {
    void loadRefs();
  }, [loadRefs, dataVersion]);

  const loadAi = useCallback(async () => {
    setAiLoading(true);
    try {
      const status = await loadAiSettingsStatus();
      setAiStatus(status);
      if (status?.provider) setAiProvider(status.provider);
      if (status?.model) setAiModel(status.model);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не удалось загрузить настройки ИИ', 'error');
    } finally {
      setAiLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    if (user) void loadAi();
  }, [user, loadAi, dataVersion]);

  const saveAiConfig = async () => {
    const key = aiApiKey.trim();
    const providerHasKey = aiStatus?.saved_providers?.includes(aiProvider) ?? false;

    if (!providerHasKey && key.length < 8) {
      showToast('Вставь API-ключ ИИ', 'info');
      return;
    }
    if (key.length > 0 && key.length < 8) {
      showToast('API-ключ слишком короткий', 'info');
      return;
    }

    setAiSaving(true);
    try {
      await saveAiSettings({ provider: aiProvider, model: aiModel.trim() || AI_DEFAULT_MODELS[aiProvider] });
      if (key) {
        await saveAiKey({ provider: aiProvider, apiKey: key });
        setAiApiKey('');
      }
      await loadAi();
      showToast(
        key
          ? providerHasKey
            ? 'Ключ ИИ заменён'
            : 'Настройки и ключ ИИ сохранены'
          : 'Настройки ИИ сохранены',
        'ok',
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не удалось сохранить настройки ИИ', 'error');
    } finally {
      setAiSaving(false);
    }
  };

  const checkAi = async () => {
    setAiChecking(true);
    try {
      await checkAiKey(aiProvider);
      showToast('Ключ ИИ работает', 'ok');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Ключ ИИ не прошёл проверку', 'error');
    } finally {
      setAiChecking(false);
    }
  };

  const removeAiKey = async () => {
    if (!window.confirm(`Удалить сохранённый ключ для «${AI_PROVIDER_LABELS[aiProvider]}»?`)) return;
    setAiDeletingKey(true);
    try {
      await deleteAiKey(aiProvider);
      setAiApiKey('');
      await loadAi();
      showToast('Ключ ИИ удалён', 'ok');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не удалось удалить ключ ИИ', 'error');
    } finally {
      setAiDeletingKey(false);
    }
  };

  const saveProfile = async () => {
    setSavingProfile(true);
    const ageNum = age.trim() === '' ? null : Math.max(10, Math.min(120, Math.round(parseNum(age))));
    const heightNum = height.trim() === '' ? null : Math.max(80, Math.min(250, round1(parseNum(height))));
    const targetNum = targetWeight.trim() === '' ? null : Math.max(20, Math.min(350, round1(parseNum(targetWeight))));
    const ok = await updateProfile({
      display_name: name.trim().slice(0, 60) || null,
      sex: sex === '' ? null : sex,
      age: ageNum,
      height_cm: heightNum,
      goal: goal === '' ? null : goal,
      target_weight_kg: targetNum,
    });
    setSavingProfile(false);
    if (ok) showToast('Профиль сохранён', 'ok');
  };

  const saveGoals = async () => {
    setSaving(true);
    const kcalVal = Math.min(10000, Math.max(500, Math.round(parseNum(kcal))));
    const fatVal = Math.min(400, Math.max(0, Math.round(parseNum(fat))));
    const restVal = Math.max(15, Math.min(600, Math.round(parseNum(rest))));
    const proteinVal = Math.min(10, Math.max(0, round1(parseNum(proteinPerKg))));
    const carbsVal = Math.min(20, Math.max(0, round1(parseNum(carbsPerKg))));
    const ok = await updateProfile({
      kcal_goal: kcalVal,
      fat_goal: fatVal,
      rest_seconds: restVal,
      protein_per_kg: proteinVal,
      carbs_per_kg: carbsVal,
    });
    setSaving(false);
    if (ok === true) {
      setKcal(String(kcalVal));
      setFat(String(fatVal));
      setRest(String(restVal));
      setProteinPerKg(String(proteinVal));
      setCarbsPerKg(String(carbsVal));
      showToast('Цели сохранены', 'ok');
    }
  };

  const selectTheme = async (theme: AccentTheme) => {
    await updateProfile({ theme });
  };

  const togglePush = async () => {
    if (!user) return;
    setPushBusy(true);
    try {
      if (pushSubscribed) {
        await disablePush();
        setPushSubscribed(false);
        showToast('Напоминания на этом устройстве выключены', 'info');
      } else {
        if (!navigator.onLine) {
          showToast('Для включения напоминаний нужен интернет', 'info');
          return;
        }
        await enablePush();
        setPushSubscribed(true);
        showToast('Напоминания включены на этом устройстве', 'ok');
      }
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Не удалось изменить настройку напоминаний',
        'error',
      );
    } finally {
      setPushBusy(false);
    }
  };

  const saveReminders = async () => {
    if (!user) return;
    if (!navigator.onLine) {
      showToast('Для сохранения времени напоминаний нужен интернет', 'info');
      return;
    }
    setSavingReminders(true);
    const ok = await updateProfile({
      reminder_workout_time: remWorkout ? remWorkout.slice(0, 5) : null,
      reminder_weigh_time: remWeigh ? remWeigh.slice(0, 5) : null,
      timezone: currentTimezone(),
    });
    setSavingReminders(false);
    if (ok) showToast('Время напоминаний сохранено', 'ok');
  };

  const pushPermission = notificationPermission();

  const addExercise = async () => {
    if (!user || addingExercise || !newExName.trim()) return;
    setAddingExercise(true);
    try {
      const { error } = await supabase.from('exercises').insert({
        user_id: user.id,
        name: newExName.trim(),
        muscle_group: newExGroup,
        is_default: false,
      });
      if (error) {
        showToast('Не удалось добавить упражнение', 'error');
        return;
      }
      setNewExName('');
      void loadRefs();
      showToast('Упражнение добавлено', 'ok');
    } finally {
      setAddingExercise(false);
    }
  };

  const deleteExercise = async (id: string) => {
    if (!user || deletingExerciseId) return;
    setDeletingExerciseId(id);
    try {
      const [setsRes, itemsRes] = await Promise.all([
        supabase.from('workout_sets').select('id', { count: 'exact', head: true }).eq('user_id', user.id).eq('exercise_id', id),
        supabase.from('workout_template_items').select('id', { count: 'exact', head: true }).eq('user_id', user.id).eq('exercise_id', id),
      ]);
      if (setsRes.error || itemsRes.error) {
        showToast('Не удалось проверить использование упражнения', 'error');
        return;
      }
      const setsCount = setsRes.count ?? 0;
      const itemsCount = itemsRes.count ?? 0;
      let message = 'Удалить упражнение?';
      if (setsCount > 0 && itemsCount > 0) {
        message = `Упражнение есть в истории тренировок (подходов: ${setsCount}) и в шаблонах (${itemsCount} шт.). При удалении эти подходы и пункты шаблонов будут удалены безвозвратно. Удалить?`;
      } else if (setsCount > 0) {
        message = `Упражнение есть в истории тренировок (подходов: ${setsCount}). При удалении история этих подходов будет удалена безвозвратно. Удалить?`;
      } else if (itemsCount > 0) {
        message = `Упражнение используется в шаблонах тренировок (${itemsCount} шт.). При удалении оно исчезнет из шаблонов. Удалить?`;
      }
      if (!window.confirm(message)) return;
      const { error } = await supabase.from('exercises').delete().eq('id', id).eq('user_id', user.id);
      if (error) {
        showToast('Не удалось удалить упражнение', 'error');
        return;
      }
      setExercises((prev) => prev.filter((e) => e.id !== id));
      showToast('Упражнение удалено', 'info');
    } finally {
      setDeletingExerciseId(null);
    }
  };

  const deleteFood = async (id: string) => {
    if (!user || deletingFoodId) return;
    if (!window.confirm('Удалить продукт из своей базы?')) return;
    setDeletingFoodId(id);
    try {
      const { error } = await supabase.from('foods').delete().eq('id', id).eq('user_id', user.id);
      if (error) {
        showToast('Не удалось удалить продукт', 'error');
        return;
      }
      setFoods((prev) => prev.filter((f) => f.id !== id));
      showToast('Продукт удалён', 'info');
    } finally {
      setDeletingFoodId(null);
    }
  };

  const clearAllData = async () => {
    if (!user || resetting) return;
    if (!navigator.onLine) {
      showToast('Нужен интернет, чтобы удалить данные', 'error');
      return;
    }
    setResetting(true);
    try {
      await deleteAllUserData(user.id);
      setResetConfirmOpen(false);
      setOpenSection(null);
      await loadRefs();
      showToast('Все записи удалены — можно начинать с чистого листа', 'ok');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Не удалось удалить данные. Попробуй ещё раз.',
        'error',
      );
    } finally {
      setResetting(false);
    }
  };

  const downloadJSON = async () => {
    if (!user || exporting) return;
    setExporting('json');
    try {
      await exportAllDataJSON(user.id);
      showToast('Файл со всеми данными скачан', 'ok');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не удалось скачать данные', 'error');
    } finally {
      setExporting(null);
    }
  };

  const downloadCSV = async () => {
    if (!user || exporting) return;
    setExporting('csv');
    try {
      await exportWeightAndFoodCSV(user.id);
      showToast('Файлы веса и еды скачаны', 'ok');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не удалось скачать данные', 'error');
    } finally {
      setExporting(null);
    }
  };

  const importBackup = async (file: File) => {
    if (!user) return;
    if (
      !window.confirm(
        'Импортировать данные из файла? Записи из файла добавятся или обновятся; данные, которых нет в файле, останутся.',
      )
    ) {
      return;
    }
    setImporting(true);
    try {
      const text = await file.text();
      const result = await importAllDataJSON(user.id, text);
      await refreshProfile();
      await loadRefs();
      await loadAi();
      showToast(
        result.imported > 0 ? `Импортировано записей: ${result.imported}` : 'Данные из файла применены',
        'ok',
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не удалось импортировать бэкап', 'error');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="max-w-lg mx-auto px-4 pt-4 pb-12 pt-safe space-y-2.5 page-enter">
      <header className="flex items-center gap-3 pb-2">
        <button type="button" onClick={onBack} className="icon-btn" aria-label="Назад">
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-[26px] font-bold leading-tight">Настройки</h1>
      </header>

      {/* Профиль */}
      <SettingsSection id="profile" title="Профиль" open={openSection === 'profile'} onToggle={toggleSection}>
        <label className="text-xs text-muted">
          Email (из аккаунта)
          <div className="field opacity-70 flex items-center mt-1">{user?.email ?? '—'}</div>
        </label>
        <label className="text-xs text-muted">
          Имя
          <input
            className="field mt-1"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Например, Алексей"
            maxLength={60}
            autoComplete="name"
          />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs text-muted">
            Возраст
            <input
              className="field tabular-nums mt-1"
              inputMode="numeric"
              value={age}
              placeholder="30"
              onChange={(e) => setAge(e.target.value)}
            />
          </label>
          <label className="text-xs text-muted">
            Рост, см
            <input
              className="field tabular-nums mt-1"
              inputMode="decimal"
              value={height}
              placeholder="180"
              onChange={(e) => setHeight(e.target.value)}
            />
          </label>
        </div>
        <div className="space-y-1">
          <span className="text-xs text-muted">Пол</span>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setSex(sex === 'male' ? '' : 'male')}
              className={`rounded-xl border min-h-[44px] text-sm font-medium ${
                sex === 'male' ? 'border-accent bg-accent-soft text-text' : 'border-border bg-surface-2 text-muted'
              }`}
            >
              Мужской
            </button>
            <button
              type="button"
              onClick={() => setSex(sex === 'female' ? '' : 'female')}
              className={`rounded-xl border min-h-[44px] text-sm font-medium ${
                sex === 'female' ? 'border-accent bg-accent-soft text-text' : 'border-border bg-surface-2 text-muted'
              }`}
            >
              Женский
            </button>
          </div>
        </div>
        <div className="space-y-1">
          <span className="text-xs text-muted">Цель</span>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => setGoal(goal === 'lose' ? '' : 'lose')}
              className={`rounded-xl border min-h-[44px] text-sm font-medium ${
                goal === 'lose' ? 'border-accent bg-accent-soft text-text' : 'border-border bg-surface-2 text-muted'
              }`}
            >
              Похудеть
            </button>
            <button
              type="button"
              onClick={() => setGoal(goal === 'maintain' ? '' : 'maintain')}
              className={`rounded-xl border min-h-[44px] text-sm font-medium ${
                goal === 'maintain' ? 'border-accent bg-accent-soft text-text' : 'border-border bg-surface-2 text-muted'
              }`}
            >
              Держать
            </button>
            <button
              type="button"
              onClick={() => setGoal(goal === 'gain' ? '' : 'gain')}
              className={`rounded-xl border min-h-[44px] text-sm font-medium ${
                goal === 'gain' ? 'border-accent bg-accent-soft text-text' : 'border-border bg-surface-2 text-muted'
              }`}
            >
              Набрать
            </button>
          </div>
        </div>
        <label className="text-xs text-muted">
          Желаемый вес, кг
          <input
            className="field tabular-nums mt-1"
            inputMode="decimal"
            value={targetWeight}
            placeholder="75"
            onChange={(e) => setTargetWeight(e.target.value)}
          />
        </label>
        <button
          type="button"
          className="btn-primary w-full"
          disabled={savingProfile}
          onClick={() => void saveProfile()}
        >
          {savingProfile ? 'Сохранение…' : 'Сохранить профиль'}
        </button>
      </SettingsSection>

      {/* Напоминания */}
      <SettingsSection id="reminders" title="Напоминания" open={openSection === 'reminders'} onToggle={toggleSection}>
        <p className="text-xs text-muted">
          Приходят на это устройство в установленное приложение. На iPhone нужна iOS 16.4+ и
          приложение, добавленное на экран «Домой».
        </p>
        {!pushSupported ? (
          <p className="text-xs text-muted">
            Этот браузер не поддерживает push-уведомления. Открой AGV HEALTH как установленное
            приложение на телефоне.
          </p>
        ) : pushPermission === 'denied' ? (
          <p className="text-xs text-muted">
            Уведомления запрещены в настройках телефона или браузера — разреши их для AGV HEALTH.
          </p>
        ) : null}
        <button
          type="button"
          className={pushSubscribed ? 'btn-secondary w-full' : 'btn-primary w-full'}
          disabled={pushBusy || !pushSupported}
          onClick={() => void togglePush()}
        >
          {pushBusy
            ? '...'
            : pushSubscribed
              ? 'Выключить напоминания на этом устройстве'
              : 'Включить напоминания на этом устройстве'}
        </button>
        <div className="grid grid-cols-2 gap-3">
          <label className="space-y-1.5">
            <span className="text-xs text-muted">Тренировка</span>
            <input
              type="time"
              className="field tabular-nums"
              value={remWorkout}
              onChange={(e) => setRemWorkout(e.target.value)}
            />
          </label>
          <label className="space-y-1.5">
            <span className="text-xs text-muted">Взвешивание</span>
            <input
              type="time"
              className="field tabular-nums"
              value={remWeigh}
              onChange={(e) => setRemWeigh(e.target.value)}
            />
          </label>
        </div>
        <p className="text-[11px] text-muted">
          Пустое поле — без напоминания. О тренировке напомним только в дни, когда в расписании
          есть тренировка; о взвешивании — если вес за этот день ещё не записан.
        </p>
        <button
          type="button"
          className="btn-primary w-full"
          disabled={savingReminders}
          onClick={() => void saveReminders()}
        >
          {savingReminders ? 'Сохранение…' : 'Сохранить время напоминаний'}
        </button>
      </SettingsSection>

      {/* Темы */}
      <SettingsSection id="theme" title="Акцентная тема" open={openSection === 'theme'} onToggle={toggleSection}>
        <div className="grid grid-cols-5 gap-2">
          {THEME_OPTIONS.map((t) => {
            const active = (profile?.theme ?? 'mono') === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => void selectTheme(t.id)}
                className={`rounded-xl border p-2 flex flex-col items-center gap-1.5 ${
                  active ? 'border-accent bg-accent-soft' : 'border-border bg-surface-2'
                }`}
              >
                <span
                  className={`w-6 h-6 rounded-full border ${
                    active ? 'border-accent' : 'border-border'
                  }`}
                  style={{ backgroundColor: t.swatch }}
                />
                <span
                  className={`text-[10px] font-medium leading-none whitespace-nowrap ${
                    active ? 'text-text' : 'text-muted'
                  }`}
                >
                  {t.id === 'mono'
                    ? 'Моно'
                    : t.id === 'blue'
                      ? 'Синий'
                      : t.id === 'lime'
                        ? 'Лайм'
                        : t.id === 'orange'
                          ? 'Оранж'
                          : 'Фиолет'}
                </span>
              </button>
            );
          })}
        </div>
      </SettingsSection>

      {/* Цели */}
      <SettingsSection id="goals" title="Цели на день и таймер" open={openSection === 'goals'} onToggle={toggleSection}>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs text-muted">
            Калории (ккал)
            <input
              className="field tabular-nums mt-1"
              inputMode="numeric"
              value={kcal}
              onChange={(e) => setKcal(e.target.value)}
            />
          </label>
          <label className="text-xs text-muted">
            Отдых (сек)
            <input
              className="field tabular-nums mt-1"
              inputMode="numeric"
              value={rest}
              onChange={(e) => setRest(e.target.value)}
            />
          </label>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs text-protein">
            Белки (г на кг)
            <input
              className="field tabular-nums mt-1"
              inputMode="decimal"
              value={proteinPerKg}
              onChange={(e) => setProteinPerKg(e.target.value)}
            />
          </label>
          <label className="text-xs text-carbs">
            Углеводы (г на кг)
            <input
              className="field tabular-nums mt-1"
              inputMode="decimal"
              value={carbsPerKg}
              onChange={(e) => setCarbsPerKg(e.target.value)}
            />
          </label>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <label className="text-xs text-protein">
            Белки (г, авто)
            <input
              className="field tabular-nums mt-1 opacity-70"
              inputMode="numeric"
              value={proteinGoal}
              readOnly
              tabIndex={-1}
            />
          </label>
          <label className="text-xs text-fat">
            Жиры (г)
            <input
              className="field tabular-nums mt-1"
              inputMode="numeric"
              value={fat}
              onChange={(e) => setFat(e.target.value)}
            />
          </label>
          <label className="text-xs text-carbs">
            Углеводы (г, авто)
            <input
              className="field tabular-nums mt-1 opacity-70"
              inputMode="numeric"
              value={carbsGoal}
              readOnly
              tabIndex={-1}
            />
          </label>
        </div>
        <p className="text-[11px] text-muted">Белки и углеводы считаются автоматически: последний вес × норма г/кг. После изменения нормы нажми «Сохранить цели».</p>
        <button
          type="button"
          className="btn-primary w-full"
          disabled={saving}
          onClick={() => void saveGoals()}
        >
          {saving ? 'Сохраняю...' : 'Сохранить цели'}
        </button>
      </SettingsSection>

      {/* ИИ-распознавание еды */}
      <SettingsSection id="ai" title="ИИ-распознавание еды" open={openSection === 'ai'} onToggle={toggleSection}>
        <div className="space-y-1">
          <p className="text-[11px] text-muted">
            {aiLoading
              ? 'Проверяю сохранённые настройки...'
              : aiStatus?.saved_providers && aiStatus.saved_providers.length > 0
                ? `Сохранённые ключи ИИ: ${aiStatus.saved_providers.map((p) => AI_PROVIDER_LABELS[p]).join(', ')}`
                : 'Ключи ИИ пока не сохранены'}
          </p>
        </div>
        <label className="block text-xs text-muted">
          Сервис ИИ
          <select
            className="field mt-1"
            value={aiProvider}
            onChange={(e) => {
              const next = e.target.value as AiProvider;
              setAiProvider(next);
              setAiModel(AI_DEFAULT_MODELS[next]);
              setAiApiKey('');
            }}
          >
            <option value="gemini">Google Gemini</option>
            <option value="openai">OpenAI</option>
            <option value="anthropic">Anthropic (Claude)</option>
          </select>
        </label>
        <label className="block text-xs text-muted">
          Модель (необязательно)
          <input
            className="field mt-1"
            type="text"
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            value={aiModel}
            placeholder={AI_DEFAULT_MODELS[aiProvider]}
            onChange={(e) => setAiModel(e.target.value)}
          />
        </label>
        <p className="text-[11px] text-muted">
          Если оставить пустым, будет использоваться модель по умолчанию: {AI_DEFAULT_MODELS[aiProvider]}.
        </p>

        {aiStatus?.saved_providers?.includes(aiProvider) && (
          <p className="text-[11px] text-ok">
            Ключ для сервиса «{AI_PROVIDER_LABELS[aiProvider]}» сохранён. Чтобы заменить — вставь новый ниже.
          </p>
        )}
        {aiStatus?.saved_providers?.includes(aiProvider) && (
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              className="btn-secondary w-full text-sm"
              disabled={aiChecking || aiDeletingKey}
              onClick={() => void checkAi()}
            >
              {aiChecking ? 'Проверяю...' : 'Проверить ключ'}
            </button>
            <button
              type="button"
              className="btn-secondary w-full text-sm text-danger border-danger/40"
              disabled={aiChecking || aiDeletingKey}
              onClick={() => void removeAiKey()}
            >
              {aiDeletingKey ? 'Удаляю...' : 'Удалить ключ'}
            </button>
          </div>
        )}
        <label className="block text-xs text-muted">
          {aiStatus?.saved_providers?.includes(aiProvider)
            ? 'Новый API-ключ (необязательно)'
            : `API-ключ для сервиса «${AI_PROVIDER_LABELS[aiProvider]}»`}
          <input
            className="field mt-1"
            type="password"
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            placeholder={
              aiStatus?.saved_providers?.includes(aiProvider)
                ? 'Оставь пустым, если не меняешь'
                : 'Вставь ключ'
            }
            value={aiApiKey}
            onChange={(e) => setAiApiKey(e.target.value)}
          />
        </label>
        <p className="text-[11px] text-muted">
          Ключ хранится в твоей базе Supabase и после сохранения не показывается. Для каждого сервиса хранится свой ключ; новый ключ заменяет старый.
        </p>

        <button
          type="button"
          className="btn-primary w-full"
          disabled={
            aiSaving ||
            aiLoading ||
            (!(aiStatus?.saved_providers?.includes(aiProvider) ?? false) && aiApiKey.trim().length < 8)
          }
          onClick={() => void saveAiConfig()}
        >
          {aiSaving ? 'Сохраняю...' : 'Сохранить настройки ИИ'}
        </button>
      </SettingsSection>

      {/* Справочник упражнений */}
      <SettingsSection id="exercises" title={`Справочник упражнений (${exercises.length})`} open={openSection === 'exercises'} onToggle={toggleSection}>
        <div className="flex gap-2">
          <input
            className="field"
            placeholder="Новое упражнение"
            value={newExName}
            onChange={(e) => setNewExName(e.target.value)}
          />
          <select
            className="field w-28 px-2"
            value={newExGroup}
            onChange={(e) => setNewExGroup(e.target.value)}
          >
            {['Грудь', 'Спина', 'Ноги', 'Плечи', 'Руки', 'Пресс', 'Общее'].map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn-primary shrink-0 px-3"
            disabled={addingExercise}
            onClick={() => void addExercise()}
            aria-label="Добавить упражнение"
          >
            <Plus className="w-5 h-5" />
          </button>
        </div>
        <div className="max-h-48 overflow-y-auto divide-y divide-border">
          {exercises.map((ex) => (
            <div key={ex.id} className="py-2 flex items-center justify-between gap-2">
              <div className="text-sm">
                <span>{ex.name}</span>
                <span className="text-xs text-muted ml-2">{ex.muscle_group}</span>
              </div>
              <button
                type="button"
                disabled={deletingExerciseId === ex.id}
                onClick={() => void deleteExercise(ex.id)}
                className="w-11 h-11 rounded-lg text-muted flex items-center justify-center disabled:opacity-50"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      </SettingsSection>

      {/* Свои продукты */}
      <SettingsSection id="foods" title={`Мои продукты (${foods.length})`} open={openSection === 'foods'} onToggle={toggleSection}>
        {foods.length === 0 ? (
          <p className="text-xs text-muted">Пока нет сохранённых продуктов.</p>
        ) : (
          <div className="max-h-48 overflow-y-auto divide-y divide-border">
            {foods.map((f) => (
              <div key={f.id} className="py-2 flex items-center justify-between gap-2">
                <div className="text-sm truncate">{f.name}</div>
                <button
                  type="button"
                  disabled={deletingFoodId === f.id}
                  onClick={() => void deleteFood(f.id)}
                  className="w-11 h-11 rounded-lg text-muted flex items-center justify-center shrink-0 disabled:opacity-50"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </SettingsSection>

      {/* Экспорт */}
      <SettingsSection id="backup" title="Резервная копия" open={openSection === 'backup'} onToggle={toggleSection}>
        <button
          type="button"
          className="btn-secondary w-full"
          disabled={exporting !== null}
          onClick={() => void downloadJSON()}
        >
          <Download className="w-4 h-4" /> {exporting === 'json' ? 'Готовлю файл...' : 'Скачать всё (JSON)'}
        </button>
        <button
          type="button"
          className="btn-secondary w-full"
          disabled={exporting !== null}
          onClick={() => void downloadCSV()}
        >
          <Download className="w-4 h-4" /> {exporting === 'csv' ? 'Готовлю файлы...' : 'Скачать вес и еду (CSV)'}
        </button>
        <label className={`btn-secondary w-full cursor-pointer ${importing ? 'opacity-60 pointer-events-none' : ''}`}>
          <Upload className="w-4 h-4" /> {importing ? 'Импортирую...' : 'Загрузить бэкап (JSON)'}
          <input
            type="file"
            accept="application/json,.json"
            className="hidden"
            disabled={importing}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void importBackup(file);
            }}
          />
        </label>
      </SettingsSection>

      {/* Очистка данных */}
      <SettingsSection id="reset" title="Начать с чистого листа" open={openSection === 'reset'} onToggle={toggleSection}>
        <p className="text-xs text-muted leading-relaxed">
          Удаляет дневник еды, вес, тренировки и подходы, шаблоны и расписание, свои продукты и
          добавленные упражнения, чат с Кочем и его память. Профиль, цели, тема и настройки ИИ
          останутся.
        </p>
        <button
          type="button"
          className="btn-secondary w-full !text-danger"
          style={{ borderColor: 'rgba(255, 93, 93, 0.28)', backgroundColor: 'rgba(255, 93, 93, 0.06)' }}
          onClick={() => setResetConfirmOpen(true)}
        >
          <Trash2 className="w-4 h-4" /> Удалить все записи
        </button>
      </SettingsSection>

      {/* Выход */}
      <button
        type="button"
        className="btn-secondary w-full !text-danger"
        style={{ borderColor: 'rgba(255, 93, 93, 0.28)', backgroundColor: 'rgba(255, 93, 93, 0.06)' }}
        onClick={() => void signOut()}
      >
        <LogOut className="w-4 h-4" /> Выйти из аккаунта
      </button>

      {resetConfirmOpen && (
        <div
          className="sheet-backdrop fixed inset-0 z-50 flex items-end justify-center"
          onClick={(e) => {
            if (e.target === e.currentTarget && !resetting) setResetConfirmOpen(false);
          }}
        >
          <div
            className="sheet-panel w-full max-w-lg pb-safe"
            role="dialog"
            aria-modal="true"
            aria-labelledby="reset-title"
          >
            <div className="sheet-handle" />
            <div className="px-5 pt-4 pb-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-danger">
                    Осторожно
                  </p>
                  <h2 id="reset-title" className="text-xl font-bold leading-tight mt-0.5">
                    Удалить все записи?
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setResetConfirmOpen(false)}
                  disabled={resetting}
                  className="icon-btn-soft shrink-0"
                  aria-label="Закрыть"
                >
                  <X className="w-[18px] h-[18px]" />
                </button>
              </div>
              <div
                className="rounded-2xl border p-3.5 space-y-2 text-sm leading-relaxed"
                style={{
                  borderColor: 'rgba(255, 93, 93, 0.28)',
                  backgroundColor: 'rgba(255, 93, 93, 0.06)',
                }}
              >
                <p>
                  Будут удалены: дневник еды, вес, тренировки и подходы, шаблоны и расписание, свои
                  продукты и добавленные упражнения, чат с Кочем и его память.
                </p>
                <p className="text-text-soft">
                  Профиль, цели, тема и настройки ИИ останутся. Отменить удаление нельзя — если
                  нужно, сначала скачай резервную копию.
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  className="btn-secondary flex-1"
                  disabled={resetting}
                  onClick={() => setResetConfirmOpen(false)}
                >
                  Отмена
                </button>
                <button
                  type="button"
                  className="btn-primary flex-[1.4]"
                  style={{
                    backgroundColor: 'var(--danger)',
                    color: '#fff',
                    boxShadow: '0 10px 24px -14px rgba(255, 93, 93, 0.7)',
                  }}
                  disabled={resetting}
                  onClick={() => void clearAllData()}
                >
                  {resetting ? 'Удаляю…' : 'Удалить навсегда'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
