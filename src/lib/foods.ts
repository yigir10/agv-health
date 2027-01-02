import type { FoodItem } from '../types/database';
import { supabase } from './supabase';

const PAGE_SIZE = 1000;

/**
 * Загружает все продукты пользователя постранично (без скрытой обрезки на 50/100 записей).
 */
export async function fetchAllUserFoods(
  userId: string,
  orderBy: 'recent' | 'name' = 'recent',
): Promise<{ data: FoodItem[] | null; error: unknown }> {
  const all: FoodItem[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    let query = supabase.from('foods').select('*').eq('user_id', userId);
    if (orderBy === 'recent') {
      query = query
        .order('is_favorite', { ascending: false })
        .order('last_used_at', { ascending: false })
        .order('id');
    } else {
      query = query.order('name').order('id');
    }
    const { data, error } = await query.range(from, from + PAGE_SIZE - 1);
    if (error) {
      return { data: all.length > 0 ? all : null, error };
    }
    const rows = (data ?? []) as FoodItem[];
    all.push(...rows);
    if (rows.length < PAGE_SIZE) break;
  }
  return { data: all, error: null };
}
