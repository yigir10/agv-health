import { ArrowLeft, Download, LogOut, Plus, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import {
  loadAiSettingsStatus,
  saveAiKey,
  saveAiSettings,
  type AiProvider,
  type AiSettingsStatus,
} from '../lib/aiFood';
import { exportAllDataJSON, exportWeightAndFoodCSV } from '../lib/exportData';
import { parseNum, round1 } from '../lib/numbers';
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

export function SettingsPage({ onBack }: SettingsPageProps) {
  const { user, profile, updateProfile, signOut, showToast } = useApp();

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

  useEffect(() => {
    if (!profile) return;
    setName(profile.display_name ?? '');
    setSex(profile.sex ?? '');
    setAge(profile.age != null ? String(profile.age) : '');
    setHeight(profile.height_cm != null ? String(profile.height_cm) : '');
    setGoal(profile.goal ?? '');
    setTargetWeight(profile.target_weight_kg != null ? String(profile.target_weight_kg) : '');
  }, [profile?.updated_at]);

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

  const loadRefs = useCallback(async () => {
    if (!user) return;
    const [exRes, foodRes] = await Promise.all([
      supabase.from('exercises').select('*').eq('user_id', user.id).order('name'),
      supabase.from('foods').select('*').eq('user_id', user.id).order('name').limit(100),
    ]);
    if (exRes.data) setExercises(exRes.data as Exercise[]);
    if (foodRes.data) setFoods(foodRes.data as FoodItem[]);
  }, [user]);

  useEffect(() => {
    void loadRefs();
  }, [loadRefs]);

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
  }, [user, loadAi]);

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
    const ok = await updateProfile({
      kcal_goal: Math.max(500, Math.round(parseNum(kcal))),
      fat_goal: Math.max(0, Math.round(parseNum(fat))),
      rest_seconds: Math.max(15, Math.min(600, Math.round(parseNum(rest)))),
      protein_per_kg: Math.min(10, Math.max(0, round1(parseNum(proteinPerKg)))),
      carbs_per_kg: Math.min(20, Math.max(0, round1(parseNum(carbsPerKg)))),
    });
    setSaving(false);
    if (ok) showToast('Цели сохранены', 'ok');
  };

  const selectTheme = async (theme: AccentTheme) => {
    await updateProfile({ theme });
  };

  const addExercise = async () => {
    if (!user || !newExName.trim()) return;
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
  };

  const deleteExercise = async (id: string) => {
    if (!window.confirm('Удалить упражнение?')) return;
    await supabase.from('exercises').delete().eq('id', id);
    setExercises((prev) => prev.filter((e) => e.id !== id));
  };

  const deleteFood = async (id: string) => {
    if (!window.confirm('Удалить продукт из своей базы?')) return;
    await supabase.from('foods').delete().eq('id', id);
    setFoods((prev) => prev.filter((f) => f.id !== id));
  };

  return (
    <div className="max-w-lg mx-auto px-4 pt-4 pb-10 pt-safe space-y-5">
      <header className="flex items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          className="w-11 h-11 rounded-xl bg-surface border border-border flex items-center justify-center"
          aria-label="Назад"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-xl font-bold">Настройки</h1>
      </header>

      {/* Профиль */}
      <section className="card space-y-3">
        <h2 className="text-sm font-semibold">Профиль</h2>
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
      </section>

      {/* Темы */}
      <section className="card space-y-3">
        <h2 className="text-sm font-semibold">Акцентная тема</h2>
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
                  className="w-6 h-6 rounded-full border border-border"
                  style={{ backgroundColor: t.swatch }}
                />
                <span className="text-[10px] text-muted truncate w-full text-center">
                  {t.label}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Цели */}
      <section className="card space-y-3">
        <h2 className="text-sm font-semibold">Цели на день и таймер</h2>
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
      </section>

      {/* ИИ-распознавание еды */}
      <section className="card space-y-3">
        <div className="space-y-1">
          <h2 className="text-sm font-semibold">ИИ-распознавание еды</h2>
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
      </section>

      {/* Справочник упражнений */}
      <section className="card space-y-3">
        <h2 className="text-sm font-semibold">Справочник упражнений ({exercises.length})</h2>
        <div className="flex gap-2">
          <input
            className="field"
            placeholder="Новое упражнение"
            value={newExName}
            onChange={(e) => setNewExName(e.target.value)}
          />
          <select
            className="field w-28 px-2 text-sm"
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
                onClick={() => void deleteExercise(ex.id)}
                className="w-8 h-8 rounded-lg text-muted flex items-center justify-center"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* Свои продукты */}
      <section className="card space-y-3">
        <h2 className="text-sm font-semibold">Мои продукты ({foods.length})</h2>
        {foods.length === 0 ? (
          <p className="text-xs text-muted">Пока нет сохранённых продуктов.</p>
        ) : (
          <div className="max-h-48 overflow-y-auto divide-y divide-border">
            {foods.map((f) => (
              <div key={f.id} className="py-2 flex items-center justify-between gap-2">
                <div className="text-sm truncate">{f.name}</div>
                <button
                  type="button"
                  onClick={() => void deleteFood(f.id)}
                  className="w-8 h-8 rounded-lg text-muted flex items-center justify-center shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Экспорт */}
      <section className="card space-y-2.5">
        <h2 className="text-sm font-semibold">Резервная копия</h2>
        <button
          type="button"
          className="btn-secondary w-full"
          onClick={() => user && void exportAllDataJSON(user.id)}
        >
          <Download className="w-4 h-4" /> Скачать всё (JSON)
        </button>
        <button
          type="button"
          className="btn-secondary w-full"
          onClick={() => user && void exportWeightAndFoodCSV(user.id)}
        >
          <Download className="w-4 h-4" /> Скачать вес и еду (CSV)
        </button>
      </section>

      {/* Выход */}
      <button
        type="button"
        className="btn-secondary w-full text-danger border-danger/40"
        onClick={() => void signOut()}
      >
        <LogOut className="w-4 h-4" /> Выйти из аккаунта
      </button>
    </div>
  );
}
