import { Camera, Image as ImageIcon, PenLine, ScanBarcode, Sparkles, Star, X } from 'lucide-react';
import { useEffect, useState, type ChangeEvent } from 'react';
import { useApp } from '../context/AppContext';
import { fileToCompressedBase64, parseFoodWithAI } from '../lib/aiFood';
import { MEAL_LABELS, MEAL_ORDER } from '../lib/dates';
import { fmtNum, parseNum, round1, safeUUID } from '../lib/numbers';
import { fetchAllUserFoods } from '../lib/foods';
import { cachedFetch, readCache } from '../lib/offlineCache';
import { insertFoodLogs, type QueuedFood } from '../lib/offlineQueue';
import { lookupBarcodeOFF } from '../lib/openFoodFacts';
import { supabase } from '../lib/supabase';
import type { AiFoodParsedItem, FoodItem, MealType } from '../types/database';
import { BarcodeScanner } from './BarcodeScanner';

type SheetMode = 'recent' | 'scan' | 'ai' | 'manual';

interface AiEditItem {
  name: string;
  gramsText: string;
  kcalText: string;
  proteinText: string;
  fatText: string;
  carbsText: string;
  base: { kcal: number; protein: number; fat: number; carbs: number };
  confidence?: 'high' | 'medium' | 'low';
  note?: string;
}

function toAiEditItems(items: AiFoodParsedItem[]): AiEditItem[] {
  return items.map((it) => {
    const grams = Math.max(1, Number(it.grams) || 0);
    const factor = 100 / grams;
    return {
      name: it.name,
      gramsText: String(it.grams),
      kcalText: String(it.kcal),
      proteinText: String(it.protein),
      fatText: String(it.fat),
      carbsText: String(it.carbs),
      base: {
        kcal: Number(it.kcal) * factor,
        protein: Number(it.protein) * factor,
        fat: Number(it.fat) * factor,
        carbs: Number(it.carbs) * factor,
      },
      confidence: it.confidence,
      note: it.note,
    };
  });
}

function editItemToParsed(item: AiEditItem): AiFoodParsedItem {
  return {
    name: item.name,
    grams: Math.max(1, parseNum(item.gramsText)),
    kcal: Math.max(0, parseNum(item.kcalText)),
    protein: Math.max(0, parseNum(item.proteinText)),
    fat: Math.max(0, parseNum(item.fatText)),
    carbs: Math.max(0, parseNum(item.carbsText)),
    confidence: item.confidence,
    note: item.note,
  };
}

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
  const [aiItems, setAiItems] = useState<AiEditItem[] | null>(null);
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
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [busy, onClose]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    void cachedFetch<FoodItem[]>(user.id, 'foods_catalog', () =>
      fetchAllUserFoods(user.id, 'recent'),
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
    if (!user) return;
    if (!navigator.onLine) {
      showToast('Для изменения избранного нужен интернет', 'info');
      return;
    }
    const next = !food.is_favorite;
    setFoods((prev) => prev.map((x) => (x.id === food.id ? { ...x, is_favorite: next } : x)));
    const { error } = await supabase
      .from('foods')
      .update({ is_favorite: next })
      .eq('id', food.id)
      .eq('user_id', user.id);
    if (error) {
      setFoods((prev) => prev.map((x) => (x.id === food.id ? { ...x, is_favorite: !next } : x)));
      showToast('Не удалось обновить избранное', 'error');
    }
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
    if (result === 'error') {
      showToast('Не удалось добавить в дневник. Попробуй ещё раз.', 'error');
      setBusy(false);
      return;
    }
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
    e.target.value = '';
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
      setAiItems(toAiEditItems(items));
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
      setAiItems(toAiEditItems(items));
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Ошибка ИИ-распознавания', 'error');
    } finally {
      setBusy(false);
    }
  };

  const updateAiItem = (
    idx: number,
    patch: Partial<
      Pick<
        AiEditItem,
        'name' | 'gramsText' | 'kcalText' | 'proteinText' | 'fatText' | 'carbsText'
      >
    >,
  ) => {
    setAiItems((prev) => {
      if (!prev) return prev;
      return prev.map((item, i) => {
        if (i !== idx) return item;
        if (patch.gramsText !== undefined) {
          const grams = Math.max(0, parseNum(patch.gramsText));
          const next = { ...item, gramsText: patch.gramsText };
          if (grams <= 0) {
            return { ...next, kcalText: '', proteinText: '', fatText: '', carbsText: '' };
          }
          const factor = grams / 100;
          return {
            ...next,
            kcalText: String(round1(item.base.kcal * factor)),
            proteinText: String(round1(item.base.protein * factor)),
            fatText: String(round1(item.base.fat * factor)),
            carbsText: String(round1(item.base.carbs * factor)),
          };
        }

        const next = { ...item, ...patch };
        const grams = Math.max(0, parseNum(item.gramsText));
        if (grams > 0) {
          const per100 = (text: string) => (Math.max(0, parseNum(text)) * 100) / grams;
          if (patch.kcalText !== undefined) next.base = { ...next.base, kcal: per100(patch.kcalText) };
          if (patch.proteinText !== undefined) {
            next.base = { ...next.base, protein: per100(patch.proteinText) };
          }
          if (patch.fatText !== undefined) next.base = { ...next.base, fat: per100(patch.fatText) };
          if (patch.carbsText !== undefined) {
            next.base = { ...next.base, carbs: per100(patch.carbsText) };
          }
        }
        return next;
      });
    });
  };

  const saveAiItems = async (alsoSaveToCatalog: boolean) => {
    if (!user || !aiItems || aiItems.length === 0) return;
    for (const it of aiItems) {
      if (!it.name.trim()) {
        showToast('Укажи название для каждой позиции', 'info');
        return;
      }
      if (parseNum(it.gramsText) <= 0) {
        showToast(`Укажи граммы для «${it.name.trim()}»`, 'info');
        return;
      }
    }
    const parsedItems = aiItems.map(editItemToParsed);
    setBusy(true);
    try {
      if (aiLabelBarcode && parsedItems.length > 0) {
        const first = parsedItems[0];
        const factor = first.grams > 0 ? 100 / first.grams : 1;
        const labelPayload = {
          user_id: user.id,
          name: first.name,
          barcode: aiLabelBarcode,
          kcal_per_100: round1(first.kcal * factor),
          protein_per_100: round1(first.protein * factor),
          fat_per_100: round1(first.fat * factor),
          carbs_per_100: round1(first.carbs * factor),
          source: 'ai_label',
          last_used_at: new Date().toISOString(),
        };

        // Уникальность по barcode — частичный индекс (where barcode is not null),
        // поэтому upsert по (user_id, barcode) не работает: ищем запись, затем update или insert.
        const { data: existingFood } = await supabase
          .from('foods')
          .select('id')
          .eq('user_id', user.id)
          .eq('barcode', aiLabelBarcode)
          .maybeSingle();

        const { data: savedFood, error: fErr } = existingFood
          ? await supabase
              .from('foods')
              .update(labelPayload)
              .eq('id', existingFood.id)
              .eq('user_id', user.id)
              .select('*')
              .single()
          : await supabase.from('foods').insert(labelPayload).select('*').single();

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

      const logEntries: QueuedFood[] = parsedItems.map((it) => ({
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
      if (result === 'error') {
        showToast('Не удалось добавить в дневник. Попробуй ещё раз.', 'error');
        return;
      }

      let catalogSaved = false;
      if (alsoSaveToCatalog && navigator.onLine) {
        const totals = parsedItems.reduce(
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
          parsedItems.length === 1
            ? parsedItems[0].name
            : parsedItems.map((x) => x.name).join(' + ').slice(0, 100);
        const { error: catalogErr } = await supabase.from('foods').insert({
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
        catalogSaved = !catalogErr;
      }

      const catalogNote =
        alsoSaveToCatalog && !catalogSaved ? ' В избранное продукт не сохранён.' : '';
      if (result === 'synced') {
        showToast(
          alsoSaveToCatalog && !catalogSaved
            ? 'Добавлено в дневник, но продукт не сохранён в избранное'
            : 'Добавлено в дневник',
          alsoSaveToCatalog && !catalogSaved ? 'info' : 'ok',
        );
      } else {
        showToast(`Нет сети — записи в очереди, отправим позже.${catalogNote}`.trim(), 'info');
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
    let productSaveFailed = false;
    if (saveToDb) {
      if (!navigator.onLine) {
        productSaveFailed = true;
      } else {
        const factor = 100 / grams;
        const { data, error } = await supabase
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
        foodId = error ? null : (data?.id ?? null);
        if (error || !foodId) productSaveFailed = true;
      }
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

    if (result === 'error') {
      setBusy(false);
      showToast('Не удалось добавить в дневник. Попробуй ещё раз.', 'error');
      return;
    }

    setBusy(false);
    if (result === 'synced') {
      showToast(
        productSaveFailed
          ? 'Добавлено в дневник, но продукт не сохранён в «Мои продукты»'
          : 'Добавлено в дневник',
        productSaveFailed ? 'info' : 'ok',
      );
    } else {
      const productNote = productSaveFailed ? ' Продукт не сохранён в «Мои продукты».' : '';
      showToast(`Нет сети — запись в очереди, отправим позже.${productNote}`.trim(), 'info');
      void syncNow();
    }
    onSaved();
  };

  const selectedGramsNum = Math.max(0, parseNum(gramsRaw));
  const selectedFactor = selectedGramsNum / 100;

  return (
    <div
      className="sheet-backdrop fixed inset-0 z-50 flex items-end justify-center"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="sheet-panel w-full max-w-lg max-h-[92dvh] flex flex-col pb-safe">
        <div className="sheet-handle" />
        <div className="flex items-center justify-between pl-5 pr-4 pt-4 pb-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-accent">
              Дневник питания
            </p>
            <h2 className="text-xl font-bold leading-tight mt-0.5">Добавить еду</h2>
          </div>
          <button type="button" onClick={onClose} className="icon-btn-soft" aria-label="Закрыть">
            <X className="w-[18px] h-[18px]" />
          </button>
        </div>

        <div className="overflow-y-auto px-5 pb-5 pt-1 space-y-4">
          {/* Выбор приёма пищи */}
          <div className="segmented grid-cols-4" role="group" aria-label="Приём пищи">
            {MEAL_ORDER.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMeal(m)}
                aria-pressed={meal === m}
                className={`segmented-item ${meal === m ? 'segmented-item-active' : ''}`}
              >
                {MEAL_LABELS[m]}
              </button>
            ))}
          </div>

          {selectedFood ? (
            <div className="space-y-4">
              <div className="card space-y-1.5">
                <p className="text-[17px] font-semibold leading-snug">{selectedFood.name}</p>
                <p className="text-xs text-muted tabular-nums leading-relaxed">
                  На 100 г: {fmtNum(selectedFood.kcal_per_100)} ккал · Б{' '}
                  {fmtNum(selectedFood.protein_per_100)} · Ж {fmtNum(selectedFood.fat_per_100)} · У{' '}
                  {fmtNum(selectedFood.carbs_per_100)}
                </p>
              </div>

              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-muted">Сколько граммов?</span>
                <input
                  className="field tabular-nums text-lg font-semibold"
                  inputMode="decimal"
                  value={gramsRaw}
                  onChange={(e) => setGramsRaw(e.target.value)}
                />
              </label>

              <div className="grid grid-cols-4 gap-2 text-center tabular-nums">
                <div className="card !p-3">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-muted">
                    ккал
                  </div>
                  <div className="text-[17px] font-bold mt-1 leading-none">
                    {fmtNum(selectedFood.kcal_per_100 * selectedFactor)}
                  </div>
                </div>
                <div className="card !p-3">
                  <div className="text-[10px] font-semibold text-protein">Б</div>
                  <div className="text-[17px] font-bold mt-1 leading-none">
                    {fmtNum(selectedFood.protein_per_100 * selectedFactor)}
                  </div>
                </div>
                <div className="card !p-3">
                  <div className="text-[10px] font-semibold text-fat">Ж</div>
                  <div className="text-[17px] font-bold mt-1 leading-none">
                    {fmtNum(selectedFood.fat_per_100 * selectedFactor)}
                  </div>
                </div>
                <div className="card !p-3">
                  <div className="text-[10px] font-semibold text-carbs">У</div>
                  <div className="text-[17px] font-bold mt-1 leading-none">
                    {fmtNum(selectedFood.carbs_per_100 * selectedFactor)}
                  </div>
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
                      className={`min-h-[56px] rounded-2xl border flex flex-col items-center justify-center gap-1.5 text-[11px] font-medium transition-colors ${
                        active
                          ? 'border-accent bg-accent-soft text-text'
                          : 'border-border bg-surface-2 text-muted'
                      }`}
                    >
                      <Icon className="w-[18px] h-[18px]" />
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
                    <p className="text-sm text-muted text-center py-6 leading-relaxed">
                      Пока пусто. Отсканируй штрихкод, используй ИИ или добавь вручную.
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-[38vh] overflow-y-auto pr-0.5">
                      {filteredFoods.map((f) => (
                        <div
                          key={f.id}
                          className="flex items-center gap-2 bg-surface-2 border border-border rounded-2xl pl-3.5 pr-1.5 py-1"
                        >
                          <button
                            type="button"
                            className="flex-1 min-w-0 text-left py-2"
                            onClick={() => {
                              setSelectedFood(f);
                              setGramsRaw('100');
                            }}
                          >
                            <div className="text-sm font-semibold truncate">{f.name}</div>
                            <div className="text-xs text-muted tabular-nums mt-0.5 truncate">
                              {fmtNum(f.kcal_per_100)} ккал / 100 г · Б {fmtNum(f.protein_per_100)}
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => void toggleFavorite(f)}
                            className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                              f.is_favorite ? 'text-accent' : 'text-faint'
                            }`}
                            aria-label="В избранное"
                          >
                            <Star
                              className="w-[18px] h-[18px]"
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
                      <p className="text-sm leading-relaxed">
                        Штрихкод{' '}
                        <span className="tabular-nums font-semibold">{missingBarcode}</span> не
                        найден в базе.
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
                      <p className="text-xs text-muted leading-relaxed">
                        {aiLabelBarcode
                          ? 'Проверь цифры с этикетки (на 100 г):'
                          : 'Проверь и при необходимости поправь результат перед сохранением:'}
                      </p>
                      {aiItems.map((it, idx) => (
                        <div
                          key={idx}
                          className="bg-surface-2 border border-border rounded-2xl p-3 space-y-2.5"
                        >
                          <div className="flex gap-2">
                            <input
                              className="field min-h-[44px] flex-1 min-w-0"
                              value={it.name}
                              onChange={(e) => updateAiItem(idx, { name: e.target.value })}
                            />
                            {aiItems.length > 1 && (
                              <button
                                type="button"
                                className="icon-btn-soft shrink-0"
                                onClick={() =>
                                  setAiItems((prev) => prev?.filter((_, i) => i !== idx) ?? null)
                                }
                                aria-label="Убрать позицию"
                              >
                                <X className="w-[18px] h-[18px]" />
                              </button>
                            )}
                          </div>
                          <div className="grid grid-cols-5 gap-1.5 text-center">
                            <label className="text-[10px] font-medium text-muted">
                              г
                              <input
                                className="field !min-h-[44px] px-1 text-center tabular-nums mt-1"
                                inputMode="decimal"
                                value={it.gramsText}
                                onChange={(e) => updateAiItem(idx, { gramsText: e.target.value })}
                              />
                            </label>
                            <label className="text-[10px] font-medium text-muted">
                              ккал
                              <input
                                className="field !min-h-[44px] px-1 text-center tabular-nums mt-1"
                                inputMode="decimal"
                                value={it.kcalText}
                                onChange={(e) => updateAiItem(idx, { kcalText: e.target.value })}
                              />
                            </label>
                            <label className="text-[10px] font-medium text-protein">
                              Б
                              <input
                                className="field !min-h-[44px] px-1 text-center tabular-nums mt-1"
                                inputMode="decimal"
                                value={it.proteinText}
                                onChange={(e) => updateAiItem(idx, { proteinText: e.target.value })}
                              />
                            </label>
                            <label className="text-[10px] font-medium text-fat">
                              Ж
                              <input
                                className="field !min-h-[44px] px-1 text-center tabular-nums mt-1"
                                inputMode="decimal"
                                value={it.fatText}
                                onChange={(e) => updateAiItem(idx, { fatText: e.target.value })}
                              />
                            </label>
                            <label className="text-[10px] font-medium text-carbs">
                              У
                              <input
                                className="field !min-h-[44px] px-1 text-center tabular-nums mt-1"
                                inputMode="decimal"
                                value={it.carbsText}
                                onChange={(e) => updateAiItem(idx, { carbsText: e.target.value })}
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
                        className="btn-ghost w-full"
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
                        className="field py-3 min-h-[96px] resize-none leading-relaxed"
                        placeholder="Например: 200 г куриной грудки, 150 г варёного риса, ложка оливкового масла"
                        value={aiText}
                        onChange={(e) => setAiText(e.target.value)}
                      />
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-2">
                          <label className="btn-secondary cursor-pointer flex-1 min-w-0 min-h-[44px] !px-2 text-[13px] whitespace-nowrap">
                            <Camera className="w-4 h-4 shrink-0" />
                            Сфоткать тарелку
                            <input
                              type="file"
                              accept="image/*"
                              capture="environment"
                              className="hidden"
                              onChange={(e) => {
                                setAiImageFile(e.target.files?.[0] ?? null);
                                e.target.value = '';
                              }}
                            />
                          </label>
                          <label className="btn-secondary cursor-pointer flex-1 min-w-0 min-h-[44px] !px-2 text-[13px] whitespace-nowrap">
                            <ImageIcon className="w-4 h-4 shrink-0" />
                            Из галереи
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(e) => {
                                setAiImageFile(e.target.files?.[0] ?? null);
                                e.target.value = '';
                              }}
                            />
                          </label>
                        </div>
                        {aiImageFile && (
                          <div className="flex items-center justify-between gap-2 bg-surface-2 border border-border rounded-2xl pl-3.5 pr-1 py-0.5">
                            <span className="text-xs text-muted truncate">
                              Фото: {aiImageFile.name}
                            </span>
                            <button
                              type="button"
                              onClick={() => setAiImageFile(null)}
                              className="w-11 h-11 rounded-xl flex items-center justify-center text-muted shrink-0"
                              aria-label="Убрать фото"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </div>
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
                  <div className="grid grid-cols-2 gap-2.5">
                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold text-muted">Граммы</span>
                      <input
                        className="field tabular-nums"
                        inputMode="decimal"
                        value={manualGrams}
                        onChange={(e) => setManualGrams(e.target.value)}
                      />
                    </label>
                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold text-muted">Ккал (всего)</span>
                      <input
                        className="field tabular-nums"
                        inputMode="decimal"
                        placeholder="0"
                        value={manualKcal}
                        onChange={(e) => setManualKcal(e.target.value)}
                      />
                    </label>
                  </div>
                  <p className="text-[11px] text-muted leading-snug">
                    Укажи калории и БЖУ <span className="text-text-soft font-medium">за всю порцию ({Math.max(0, round1(parseNum(manualGrams))) || 0} г)</span>.
                  </p>
                  <div className="grid grid-cols-3 gap-2.5">
                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold text-protein">Белки (г)</span>
                      <input
                        className="field tabular-nums"
                        inputMode="decimal"
                        placeholder="0"
                        value={manualP}
                        onChange={(e) => setManualP(e.target.value)}
                      />
                    </label>
                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold text-fat">Жиры (г)</span>
                      <input
                        className="field tabular-nums"
                        inputMode="decimal"
                        placeholder="0"
                        value={manualF}
                        onChange={(e) => setManualF(e.target.value)}
                      />
                    </label>
                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold text-carbs">Углеводы (г)</span>
                      <input
                        className="field tabular-nums"
                        inputMode="decimal"
                        placeholder="0"
                        value={manualC}
                        onChange={(e) => setManualC(e.target.value)}
                      />
                    </label>
                  </div>
                  <label className="flex items-center gap-2.5 text-sm text-text-soft min-h-[44px]">
                    <input
                      type="checkbox"
                      checked={saveToDb}
                      onChange={(e) => setSaveToDb(e.target.checked)}
                      className="w-5 h-5 rounded accent-[var(--accent)]"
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
