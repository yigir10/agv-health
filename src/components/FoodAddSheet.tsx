import { Camera, PenLine, ScanBarcode, Sparkles, Star, X } from 'lucide-react';
import { useEffect, useState, type ChangeEvent } from 'react';
import { useApp } from '../context/AppContext';
import { fileToCompressedBase64, parseFoodWithAI } from '../lib/aiFood';
import { MEAL_LABELS, MEAL_ORDER } from '../lib/dates';
import { fmtNum, parseNum, round1, safeUUID } from '../lib/numbers';
import { cachedFetch, readCache } from '../lib/offlineCache';
import { insertFoodLogs, type QueuedFood } from '../lib/offlineQueue';
import { lookupBarcodeOFF } from '../lib/openFoodFacts';
import { supabase } from '../lib/supabase';
import type { AiFoodParsedItem, FoodItem, MealType } from '../types/database';
import { BarcodeScanner } from './BarcodeScanner';

type SheetMode = 'recent' | 'scan' | 'ai' | 'manual';

interface FoodAddSheetProps {
  logDate: string;
  initialMeal: MealType;
  onClose: () => void;
  onSaved: () => void;
}

export function FoodAddSheet({ logDate, initialMeal, onClose, onSaved }: FoodAddSheetProps) {
  const { user, showToast, syncNow } = useApp();

  const [mode, setMode] = useState<SheetMode>('recent');
  const [meal, setMeal] = useState<MealType>(initialMeal);
  const [foods, setFoods] = useState<FoodItem[]>([]);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);

  // Выбранный продукт для ввода граммов
  const [selectedFood, setSelectedFood] = useState<FoodItem | null>(null);
  const [gramsRaw, setGramsRaw] = useState('100');

  // Сканер: когда товар не найден
  const [missingBarcode, setMissingBarcode] = useState<string | null>(null);

  // ИИ-ввод
  const [aiText, setAiText] = useState('');
  const [aiImageFile, setAiImageFile] = useState<File | null>(null);
  const [aiItems, setAiItems] = useState<AiFoodParsedItem[] | null>(null);
  const [aiLabelBarcode, setAiLabelBarcode] = useState<string | null>(null);

  // Ручной ввод
  const [manualName, setManualName] = useState('');
  const [manualGrams, setManualGrams] = useState('100');
  const [manualKcal, setManualKcal] = useState('');
  const [manualP, setManualP] = useState('');
  const [manualF, setManualF] = useState('');
  const [manualC, setManualC] = useState('');
  const [saveToDb, setSaveToDb] = useState(true);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    void cachedFetch<FoodItem[]>(user.id, 'foods_catalog', () =>
      supabase
        .from('foods')
        .select('*')
        .eq('user_id', user.id)
        .order('is_favorite', { ascending: false })
        .order('last_used_at', { ascending: false })
        .limit(50),
    ).then(({ data }) => {
      if (!cancelled && data) setFoods(data);
    });
    return () => {
      cancelled = true;
    };
  }, [user]);

  const filteredFoods = foods.filter((f) =>
    f.name.toLowerCase().includes(search.trim().toLowerCase()),
  );

  const toggleFavorite = async (food: FoodItem) => {
    const next = !food.is_favorite;
    setFoods((prev) => prev.map((x) => (x.id === food.id ? { ...x, is_favorite: next } : x)));
    await supabase.from('foods').update({ is_favorite: next }).eq('id', food.id);
  };

  const logSelectedFood = async () => {
    if (!user || !selectedFood) return;
    const grams = Math.max(1, parseNum(gramsRaw));
    const factor = grams / 100;

    setBusy(true);
    const entry: QueuedFood = {
      id: safeUUID(),
      user_id: user.id,
      log_date: logDate,
      meal_type: meal,
      food_id: selectedFood.id,
      name: selectedFood.name,
      grams: round1(grams),
      kcal: round1(Number(selectedFood.kcal_per_100) * factor),
      protein: round1(Number(selectedFood.protein_per_100) * factor),
      fat: round1(Number(selectedFood.fat_per_100) * factor),
      carbs: round1(Number(selectedFood.carbs_per_100) * factor),
      created_at: new Date().toISOString(),
    };
    const result = await insertFoodLogs([entry]);
    if (result === 'synced') {
      await supabase
        .from('foods')
        .update({ last_used_at: new Date().toISOString() })
        .eq('id', selectedFood.id);
      showToast('Добавлено в дневник', 'ok');
    } else {
      showToast('Нет сети — запись в очереди, отправим позже', 'info');
      void syncNow();
    }
    setBusy(false);
    onSaved();
  };

  const handleBarcodeDetected = async (barcode: string) => {
    if (!user) return;
    setBusy(true);
    setMissingBarcode(null);

    try {
      // 1. Сначала ищем в своей базе (без сети — в сохранённом каталоге)
      let local: FoodItem | null = null;
      if (navigator.onLine) {
        const { data: localData } = await supabase
          .from('foods')
          .select('*')
          .eq('user_id', user.id)
          .eq('barcode', barcode)
          .maybeSingle();
        local = (localData as FoodItem | null) ?? null;
      } else {
        const cachedFoods = readCache<FoodItem[]>(user.id, 'foods_catalog') ?? [];
        local = cachedFoods.find((f) => f.barcode === barcode) ?? null;
      }

      if (local) {
        setSelectedFood(local);
        setGramsRaw('100');
        return;
      }

      if (!navigator.onLine) {
        showToast('Нужен интернет, чтобы найти товар по штрихкоду', 'info');
        setMissingBarcode(barcode);
        return;
      }

      // 2. Затем ищем в Open Food Facts и кешируем к себе
      const off = await lookupBarcodeOFF(barcode);
      if (!off) {
        setMissingBarcode(barcode);
        showToast('Товар не найден — можно сфоткать этикетку', 'info');
        return;
      }

      const { data: saved, error } = await supabase
        .from('foods')
        .insert({
          user_id: user.id,
          name: off.name,
          barcode: off.barcode,
          kcal_per_100: off.kcal_per_100,
          protein_per_100: off.protein_per_100,
          fat_per_100: off.fat_per_100,
          carbs_per_100: off.carbs_per_100,
          source: 'open_food_facts',
          is_favorite: false,
          last_used_at: new Date().toISOString(),
        })
        .select('*')
        .single();

      if (error || !saved) {
        showToast('Ошибка сохранения продукта', 'error');
        return;
      }
      setSelectedFood(saved as FoodItem);
      setGramsRaw('100');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Ошибка поиска штрихкода', 'error');
      setMissingBarcode(barcode);
    } finally {
      setBusy(false);
    }
  };

  const handleLabelPhoto = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !missingBarcode) return;
    setBusy(true);
    try {
      const { base64, mimeType } = await fileToCompressedBase64(file);
      const items = await parseFoodWithAI({
        mode: 'label',
        imageBase64: base64,
        mimeType,
        text: `Штрихкод: ${missingBarcode}`,
      });
      setAiLabelBarcode(missingBarcode);
      setAiItems(items);
      setMode('ai');
      setMissingBarcode(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не удалось прочитать этикетку', 'error');
    } finally {
      setBusy(false);
    }
  };

  const runAiMealParse = async () => {
    if (!aiText.trim() && !aiImageFile) {
      showToast('Напиши, что съел, или прикрепи фото', 'info');
      return;
    }
    setBusy(true);
    setAiLabelBarcode(null);
    try {
      let imageBase64: string | undefined;
      let mimeType: string | undefined;
      if (aiImageFile) {
        const compressed = await fileToCompressedBase64(aiImageFile);
        imageBase64 = compressed.base64;
        mimeType = compressed.mimeType;
      }
      const items = await parseFoodWithAI({
        mode: 'meal',
        text: aiText.trim() || undefined,
        imageBase64,
        mimeType,
      });
      setAiItems(items);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Ошибка ИИ-распознавания', 'error');
    } finally {
      setBusy(false);
    }
  };

  const updateAiItem = (idx: number, patch: Partial<AiFoodParsedItem>) => {
    setAiItems((prev) => {
      if (!prev) return prev;
      return prev.map((item, i) => {
        if (i !== idx) return item;
        if (patch.grams !== undefined && item.grams > 0 && patch.kcal === undefined) {
          const ratio = patch.grams / item.grams;
          return {
            ...item,
            grams: patch.grams,
            kcal: round1(item.kcal * ratio),
            protein: round1(item.protein * ratio),
            fat: round1(item.fat * ratio),
            carbs: round1(item.carbs * ratio),
          };
        }
        return { ...item, ...patch };
      });
    });
  };

  const saveAiItems = async (alsoSaveToCatalog: boolean) => {
    if (!user || !aiItems || aiItems.length === 0) return;
    setBusy(true);
    try {
      if (aiLabelBarcode && aiItems.length > 0) {
        const first = aiItems[0];
        const factor = first.grams > 0 ? 100 / first.grams : 1;
        const { data: savedFood, error: fErr } = await supabase
          .from('foods')
          .upsert(
            {
              user_id: user.id,
              name: first.name,
              barcode: aiLabelBarcode,
              kcal_per_100: round1(first.kcal * factor),
              protein_per_100: round1(first.protein * factor),
              fat_per_100: round1(first.fat * factor),
              carbs_per_100: round1(first.carbs * factor),
              source: 'ai_label',
              last_used_at: new Date().toISOString(),
            },
            { onConflict: 'user_id,barcode' },
          )
          .select('*')
          .single();

        if (fErr || !savedFood) {
          showToast('Не удалось сохранить продукт', 'error');
          return;
        }
        setAiItems(null);
        setAiLabelBarcode(null);
        setSelectedFood(savedFood as FoodItem);
        setGramsRaw('100');
        showToast('Продукт сохранён — укажи граммы', 'ok');
        return;
      }

      const logEntries: QueuedFood[] = aiItems.map((it) => ({
        id: safeUUID(),
        user_id: user.id,
        log_date: logDate,
        meal_type: meal,
        food_id: null,
        name: it.name.trim() || 'Блюдо',
        grams: round1(Math.max(1, it.grams)),
        kcal: round1(Math.max(0, it.kcal)),
        protein: round1(Math.max(0, it.protein)),
        fat: round1(Math.max(0, it.fat)),
        carbs: round1(Math.max(0, it.carbs)),
        created_at: new Date().toISOString(),
      }));

      const result = await insertFoodLogs(logEntries);

      if (alsoSaveToCatalog && navigator.onLine) {
        const totals = aiItems.reduce(
          (acc, it) => ({
            grams: acc.grams + it.grams,
            kcal: acc.kcal + it.kcal,
            protein: acc.protein + it.protein,
            fat: acc.fat + it.fat,
            carbs: acc.carbs + it.carbs,
          }),
          { grams: 0, kcal: 0, protein: 0, fat: 0, carbs: 0 },
        );
        const factor = totals.grams > 0 ? 100 / totals.grams : 1;
        const combinedName =
          aiItems.length === 1 ? aiItems[0].name : aiItems.map((x) => x.name).join(' + ').slice(0, 100);
        await supabase.from('foods').insert({
          user_id: user.id,
          name: combinedName,
          barcode: null,
          kcal_per_100: round1(totals.kcal * factor),
          protein_per_100: round1(totals.protein * factor),
          fat_per_100: round1(totals.fat * factor),
          carbs_per_100: round1(totals.carbs * factor),
          source: 'ai_meal',
          is_favorite: true,
          last_used_at: new Date().toISOString(),
        });
      }

      if (result === 'synced') {
        showToast('Добавлено в дневник', 'ok');
      } else {
        showToast('Нет сети — записи в очереди, отправим позже', 'info');
        void syncNow();
      }
      onSaved();
    } finally {
      setBusy(false);
    }
  };

  const saveManual = async () => {
    if (!user) return;
    const name = manualName.trim();
    const grams = Math.max(1, parseNum(manualGrams));
    const kcal = Math.max(0, parseNum(manualKcal));
    const protein = Math.max(0, parseNum(manualP));
    const fat = Math.max(0, parseNum(manualF));
    const carbs = Math.max(0, parseNum(manualC));

    if (!name) {
      showToast('Укажи название продукта', 'info');
      return;
    }

    setBusy(true);
    let foodId: string | null = null;
    if (saveToDb && navigator.onLine) {
      const factor = 100 / grams;
      const { data } = await supabase
        .from('foods')
        .insert({
          user_id: user.id,
          name,
          barcode: null,
          kcal_per_100: round1(kcal * factor),
          protein_per_100: round1(protein * factor),
          fat_per_100: round1(fat * factor),
          carbs_per_100: round1(carbs * factor),
          source: 'user',
          is_favorite: false,
          last_used_at: new Date().toISOString(),
        })
        .select('id')
        .single();
      foodId = data?.id ?? null;
    }

    const result = await insertFoodLogs([
      {
        id: safeUUID(),
        user_id: user.id,
        log_date: logDate,
        meal_type: meal,
        food_id: foodId,
        name,
        grams: round1(grams),
        kcal: round1(kcal),
        protein: round1(protein),
        fat: round1(fat),
        carbs: round1(carbs),
        created_at: new Date().toISOString(),
      },
    ]);

    setBusy(false);
    if (result === 'synced') {
      showToast('Добавлено в дневник', 'ok');
    } else {
      showToast('Нет сети — запись в очереди, отправим позже', 'info');
      void syncNow();
    }
    onSaved();
  };

  const selectedGramsNum = Math.max(0, parseNum(gramsRaw));
  const selectedFactor = selectedGramsNum / 100;

  return (
    <div className="sheet-backdrop fixed inset-0 z-50 flex items-end justify-center">
      <div className="sheet-panel w-full max-w-lg bg-surface border-t border-border rounded-t-3xl max-h-[92vh] flex flex-col pb-safe">
        <div className="flex items-center justify-between px-4 pt-4 pb-3 border-b border-border">
          <h2 className="text-lg font-semibold">Добавить еду</h2>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-xl bg-surface-2 flex items-center justify-center text-muted"
            aria-label="Закрыть"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto p-4 space-y-4">
          {/* Выбор приёма пищи */}
          <div className="grid grid-cols-4 gap-1.5 bg-surface-2 p-1 rounded-xl">
            {MEAL_ORDER.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMeal(m)}
                className={`py-2 rounded-lg text-xs font-medium transition-colors ${
                  meal === m ? 'bg-accent text-accent-fg' : 'text-muted'
                }`}
              >
                {MEAL_LABELS[m]}
              </button>
            ))}
          </div>

          {selectedFood ? (
            <div className="space-y-4">
              <div className="card space-y-2">
                <p className="font-semibold">{selectedFood.name}</p>
                <p className="text-xs text-muted tabular-nums">
                  На 100 г: {fmtNum(selectedFood.kcal_per_100)} ккал · Б{' '}
                  {fmtNum(selectedFood.protein_per_100)} · Ж {fmtNum(selectedFood.fat_per_100)} · У{' '}
                  {fmtNum(selectedFood.carbs_per_100)}
                </p>
              </div>

              <div>
                <label className="text-xs text-muted block mb-1.5">Сколько граммов?</label>
                <input
                  className="field tabular-nums text-lg font-semibold"
                  inputMode="decimal"
                  value={gramsRaw}
                  onChange={(e) => setGramsRaw(e.target.value)}
                />
              </div>

              <div className="grid grid-cols-4 gap-2 text-center tabular-nums">
                <div className="card p-2.5">
                  <div className="text-[11px] text-muted">ккал</div>
                  <div className="font-semibold">{fmtNum(selectedFood.kcal_per_100 * selectedFactor)}</div>
                </div>
                <div className="card p-2.5">
                  <div className="text-[11px] text-protein">Б</div>
                  <div className="font-semibold">{fmtNum(selectedFood.protein_per_100 * selectedFactor)}</div>
                </div>
                <div className="card p-2.5">
                  <div className="text-[11px] text-fat">Ж</div>
                  <div className="font-semibold">{fmtNum(selectedFood.fat_per_100 * selectedFactor)}</div>
                </div>
                <div className="card p-2.5">
                  <div className="text-[11px] text-carbs">У</div>
                  <div className="font-semibold">{fmtNum(selectedFood.carbs_per_100 * selectedFactor)}</div>
                </div>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  className="btn-secondary flex-1"
                  onClick={() => setSelectedFood(null)}
                >
                  Назад
                </button>
                <button
                  type="button"
                  className="btn-primary flex-[2]"
                  disabled={busy || selectedGramsNum <= 0}
                  onClick={() => void logSelectedFood()}
                >
                  {busy ? 'Сохраняю...' : 'Добавить'}
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Переключатель режимов */}
              <div className="grid grid-cols-4 gap-2">
                {[
                  { id: 'recent' as SheetMode, label: 'Недавнее', icon: Star },
                  { id: 'scan' as SheetMode, label: 'Сканер', icon: ScanBarcode },
                  { id: 'ai' as SheetMode, label: 'ИИ', icon: Sparkles },
                  { id: 'manual' as SheetMode, label: 'Вручную', icon: PenLine },
                ].map((tab) => {
                  const Icon = tab.icon;
                  const active = mode === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        setMode(tab.id);
                        setMissingBarcode(null);
                      }}
                      className={`min-h-[48px] rounded-xl border flex flex-col items-center justify-center gap-1 text-[11px] font-medium ${
                        active
                          ? 'border-accent bg-accent-soft text-text'
                          : 'border-border bg-surface-2 text-muted'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {mode === 'recent' && (
                <div className="space-y-3">
                  <input
                    className="field"
                    placeholder="Поиск по своим продуктам"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                  {filteredFoods.length === 0 ? (
                    <p className="text-sm text-muted text-center py-6">
                      Пока пусто. Отсканируй штрихкод, используй ИИ или добавь вручную.
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-[38vh] overflow-y-auto pr-0.5">
                      {filteredFoods.map((f) => (
                        <div
                          key={f.id}
                          className="flex items-center gap-2 bg-surface-2 border border-border rounded-xl p-3"
                        >
                          <button
                            type="button"
                            className="flex-1 text-left"
                            onClick={() => {
                              setSelectedFood(f);
                              setGramsRaw('100');
                            }}
                          >
                            <div className="text-sm font-medium">{f.name}</div>
                            <div className="text-xs text-muted tabular-nums">
                              {fmtNum(f.kcal_per_100)} ккал / 100 г · Б {fmtNum(f.protein_per_100)}
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => void toggleFavorite(f)}
                            className={`w-10 h-10 rounded-lg flex items-center justify-center ${
                              f.is_favorite ? 'text-accent' : 'text-muted'
                            }`}
                            aria-label="В избранное"
                          >
                            <Star
                              className="w-4 h-4"
                              fill={f.is_favorite ? 'currentColor' : 'none'}
                            />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {mode === 'scan' && (
                <div className="space-y-3">
                  {busy ? (
                    <div className="card text-center py-8 text-sm text-muted">Ищу продукт...</div>
                  ) : missingBarcode ? (
                    <div className="card space-y-3">
                      <p className="text-sm">
                        Штрихкод <span className="tabular-nums font-semibold">{missingBarcode}</span> не найден в базе.
                      </p>
                      <label className="btn-primary cursor-pointer">
                        <Camera className="w-4 h-4" />
                        Сфоткать состав / БЖУ
                        <input
                          type="file"
                          accept="image/*"
                          capture="environment"
                          className="hidden"
                          onChange={(e) => void handleLabelPhoto(e)}
                        />
                      </label>
                      <button
                        type="button"
                        className="btn-secondary w-full"
                        onClick={() => setMissingBarcode(null)}
                      >
                        Сканировать другой
                      </button>
                    </div>
                  ) : (
                    <BarcodeScanner onDetected={(code) => void handleBarcodeDetected(code)} />
                  )}
                </div>
              )}

              {mode === 'ai' && (
                <div className="space-y-3">
                  {aiItems ? (
                    <div className="space-y-3">
                      <p className="text-xs text-muted">
                        {aiLabelBarcode
                          ? 'Проверь цифры с этикетки (на 100 г):'
                          : 'Проверь и при необходимости поправь результат перед сохранением:'}
                      </p>
                      {aiItems.map((it, idx) => (
                        <div key={idx} className="bg-surface-2 border border-border rounded-xl p-3 space-y-2">
                          <div className="flex gap-2">
                            <input
                              className="field min-h-[42px] text-sm"
                              value={it.name}
                              onChange={(e) => updateAiItem(idx, { name: e.target.value })}
                            />
                            {aiItems.length > 1 && (
                              <button
                                type="button"
                                className="w-10 h-10 shrink-0 rounded-xl border border-border text-muted flex items-center justify-center"
                                onClick={() => setAiItems((prev) => prev?.filter((_, i) => i !== idx) ?? null)}
                              >
                                <X className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                          <div className="grid grid-cols-5 gap-1.5 text-center">
                            <label className="text-[10px] text-muted">
                              г
                              <input
                                className="field min-h-[38px] px-1 text-center tabular-nums mt-0.5"
                                inputMode="decimal"
                                value={String(it.grams)}
                                onChange={(e) => updateAiItem(idx, { grams: parseNum(e.target.value) })}
                              />
                            </label>
                            <label className="text-[10px] text-muted">
                              ккал
                              <input
                                className="field min-h-[38px] px-1 text-center tabular-nums mt-0.5"
                                inputMode="decimal"
                                value={String(it.kcal)}
                                onChange={(e) => updateAiItem(idx, { kcal: parseNum(e.target.value) })}
                              />
                            </label>
                            <label className="text-[10px] text-protein">
                              Б
                              <input
                                className="field min-h-[38px] px-1 text-center tabular-nums mt-0.5"
                                inputMode="decimal"
                                value={String(it.protein)}
                                onChange={(e) => updateAiItem(idx, { protein: parseNum(e.target.value) })}
                              />
                            </label>
                            <label className="text-[10px] text-fat">
                              Ж
                              <input
                                className="field min-h-[38px] px-1 text-center tabular-nums mt-0.5"
                                inputMode="decimal"
                                value={String(it.fat)}
                                onChange={(e) => updateAiItem(idx, { fat: parseNum(e.target.value) })}
                              />
                            </label>
                            <label className="text-[10px] text-carbs">
                              У
                              <input
                                className="field min-h-[38px] px-1 text-center tabular-nums mt-0.5"
                                inputMode="decimal"
                                value={String(it.carbs)}
                                onChange={(e) => updateAiItem(idx, { carbs: parseNum(e.target.value) })}
                              />
                            </label>
                          </div>
                          {it.note && <p className="text-[11px] text-muted">{it.note}</p>}
                        </div>
                      ))}

                      <button
                        type="button"
                        className="btn-primary w-full"
                        disabled={busy}
                        onClick={() => void saveAiItems(false)}
                      >
                        {busy
                          ? 'Сохраняю...'
                          : aiLabelBarcode
                            ? 'Сохранить продукт в базу'
                            : 'Добавить в дневник'}
                      </button>
                      {!aiLabelBarcode && (
                        <button
                          type="button"
                          className="btn-secondary w-full"
                          disabled={busy}
                          onClick={() => void saveAiItems(true)}
                        >
                          Добавить и сохранить в избранное
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn-secondary w-full"
                        onClick={() => {
                          setAiItems(null);
                          setAiLabelBarcode(null);
                        }}
                      >
                        Отмена
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <textarea
                        className="field py-3 min-h-[92px] resize-none"
                        placeholder="Например: 200 г куриной грудки, 150 г варёного риса, ложка оливкового масла"
                        value={aiText}
                        onChange={(e) => setAiText(e.target.value)}
                      />
                      <label className="btn-secondary cursor-pointer w-full">
                        <Camera className="w-4 h-4" />
                        {aiImageFile ? `Фото: ${aiImageFile.name}` : 'Прикрепить фото тарелки'}
                        <input
                          type="file"
                          accept="image/*"
                          capture="environment"
                          className="hidden"
                          onChange={(e) => setAiImageFile(e.target.files?.[0] ?? null)}
                        />
                      </label>
                      <button
                        type="button"
                        className="btn-primary w-full"
                        disabled={busy}
                        onClick={() => void runAiMealParse()}
                      >
                        <Sparkles className="w-4 h-4" />
                        {busy ? 'Анализирую...' : 'Распознать через ИИ'}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {mode === 'manual' && (
                <div className="space-y-3">
                  <input
                    className="field"
                    placeholder="Название продукта или блюда"
                    value={manualName}
                    onChange={(e) => setManualName(e.target.value)}
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-xs text-muted">
                      Граммы
                      <input
                        className="field tabular-nums mt-1"
                        inputMode="decimal"
                        value={manualGrams}
                        onChange={(e) => setManualGrams(e.target.value)}
                      />
                    </label>
                    <label className="text-xs text-muted">
                      Ккал (всего)
                      <input
                        className="field tabular-nums mt-1"
                        inputMode="decimal"
                        placeholder="0"
                        value={manualKcal}
                        onChange={(e) => setManualKcal(e.target.value)}
                      />
                    </label>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <label className="text-xs text-protein">
                      Белки (г)
                      <input
                        className="field tabular-nums mt-1"
                        inputMode="decimal"
                        placeholder="0"
                        value={manualP}
                        onChange={(e) => setManualP(e.target.value)}
                      />
                    </label>
                    <label className="text-xs text-fat">
                      Жиры (г)
                      <input
                        className="field tabular-nums mt-1"
                        inputMode="decimal"
                        placeholder="0"
                        value={manualF}
                        onChange={(e) => setManualF(e.target.value)}
                      />
                    </label>
                    <label className="text-xs text-carbs">
                      Углеводы (г)
                      <input
                        className="field tabular-nums mt-1"
                        inputMode="decimal"
                        placeholder="0"
                        value={manualC}
                        onChange={(e) => setManualC(e.target.value)}
                      />
                    </label>
                  </div>
                  <label className="flex items-center gap-2.5 text-sm text-muted py-1">
                    <input
                      type="checkbox"
                      checked={saveToDb}
                      onChange={(e) => setSaveToDb(e.target.checked)}
                      className="w-5 h-5 accent-current rounded"
                    />
                    Сохранить в мои продукты
                  </label>
                  <button
                    type="button"
                    className="btn-primary w-full"
                    disabled={busy}
                    onClick={() => void saveManual()}
                  >
                    {busy ? 'Сохраняю...' : 'Добавить'}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
