import { ArrowLeft, Download, LogOut, Plus, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import { exportAllDataJSON, exportWeightAndFoodCSV } from '../lib/exportData';
import { parseNum } from '../lib/numbers';
import { supabase } from '../lib/supabase';
import { THEME_OPTIONS } from '../lib/theme';
import type { AccentTheme, Exercise, FoodItem } from '../types/database';

interface SettingsPageProps {
  onBack: () => void;
}

export function SettingsPage({ onBack }: SettingsPageProps) {
  const { user, profile, updateProfile, signOut, showToast } = useApp();

  const [kcal, setKcal] = useState(String(profile?.kcal_goal ?? 2200));
  const [protein, setProtein] = useState(String(profile?.protein_goal ?? 150));
  const [fat, setFat] = useState(String(profile?.fat_goal ?? 70));
  const [carbs, setCarbs] = useState(String(profile?.carbs_goal ?? 240));
  const [rest, setRest] = useState(String(profile?.rest_seconds ?? 90));
  const [saving, setSaving] = useState(false);

  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [newExName, setNewExName] = useState('');
  const [newExGroup, setNewExGroup] = useState('Общее');
  const [foods, setFoods] = useState<FoodItem[]>([]);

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

  const saveGoals = async () => {
    setSaving(true);
    const ok = await updateProfile({
      kcal_goal: Math.max(500, Math.round(parseNum(kcal))),
      protein_goal: Math.max(0, Math.round(parseNum(protein))),
      fat_goal: Math.max(0, Math.round(parseNum(fat))),
      carbs_goal: Math.max(0, Math.round(parseNum(carbs))),
      rest_seconds: Math.max(15, Math.min(600, Math.round(parseNum(rest)))),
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
        <div className="grid grid-cols-3 gap-2">
          <label className="text-xs text-protein">
            Белки (г)
            <input
              className="field tabular-nums mt-1"
              inputMode="numeric"
              value={protein}
              onChange={(e) => setProtein(e.target.value)}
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
            Углеводы (г)
            <input
              className="field tabular-nums mt-1"
              inputMode="numeric"
              value={carbs}
              onChange={(e) => setCarbs(e.target.value)}
            />
          </label>
        </div>
        <button
          type="button"
          className="btn-primary w-full"
          disabled={saving}
          onClick={() => void saveGoals()}
        >
          {saving ? 'Сохраняю...' : 'Сохранить цели'}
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
