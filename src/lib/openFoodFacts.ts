import { round1 } from './numbers';

export interface OffProduct {
  barcode: string;
  name: string;
  kcal_per_100: number;
  protein_per_100: number;
  fat_per_100: number;
  carbs_per_100: number;
}

interface OffResponse {
  status: number;
  product?: {
    product_name?: string;
    product_name_ru?: string;
    brands?: string;
    nutriments?: Record<string, unknown>;
  };
}

function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

export async function lookupBarcodeOFF(rawBarcode: string): Promise<OffProduct | null> {
  const barcode = rawBarcode.trim();
  if (!barcode) return null;

  const url = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(barcode)}.json?fields=product_name,product_name_ru,brands,nutriments`;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 15_000);
  let res: Response;
  try {
    res = await fetch(url, { signal: controller.signal });
  } catch {
    throw new Error('База Open Food Facts не отвечает. Проверь интернет и попробуй ещё раз.');
  } finally {
    window.clearTimeout(timer);
  }
  if (!res.ok) {
    throw new Error('Не удалось связаться с базой Open Food Facts.');
  }

  const data = (await res.json()) as OffResponse;
  if (data.status !== 1 || !data.product) return null;

  const p = data.product;
  const nut = p.nutriments ?? {};
  const kcalDirect = num(nut['energy-kcal_100g']);
  const kj = num(nut['energy-kj_100g']);
  const kcal = kcalDirect > 0 ? kcalDirect : kj > 0 ? kj / 4.184 : 0;

  const baseName = (p.product_name_ru || p.product_name || 'Продукт').trim();
  const brand = (p.brands || '').split(',')[0]?.trim();
  const name = brand && !baseName.toLowerCase().includes(brand.toLowerCase())
    ? `${baseName} (${brand})`
    : baseName;

  return {
    barcode,
    name: name.slice(0, 120),
    kcal_per_100: round1(kcal),
    protein_per_100: round1(num(nut['proteins_100g'])),
    fat_per_100: round1(num(nut['fat_100g'])),
    carbs_per_100: round1(num(nut['carbohydrates_100g'])),
  };
}
