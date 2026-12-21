import type { AccentTheme } from '../types/database';

export interface ThemeOption {
  id: AccentTheme;
  label: string;
  swatch: string;
}

export const THEME_OPTIONS: ThemeOption[] = [
  { id: 'mono', label: 'Монохром', swatch: '#F5F5F7' },
  { id: 'blue', label: 'Синий', swatch: '#3B82F6' },
  { id: 'lime', label: 'Лайм', swatch: '#A3E635' },
  { id: 'orange', label: 'Оранжевый', swatch: '#FB923C' },
  { id: 'violet', label: 'Фиолетовый', swatch: '#A78BFA' },
];

const THEME_STORAGE_KEY = 'agv_health_theme';

export function applyTheme(theme: AccentTheme): void {
  document.documentElement.setAttribute('data-theme', theme);
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // ignore storage quota errors
  }
}

export function loadSavedTheme(): AccentTheme {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === 'mono' || raw === 'blue' || raw === 'lime' || raw === 'orange' || raw === 'violet') {
      return raw;
    }
  } catch {
    // ignore
  }
  return 'mono';
}
