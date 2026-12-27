import { Dumbbell, House, LineChart, Sparkles, Utensils } from 'lucide-react';
import type { AppTab } from '../types/database';

interface BottomNavProps {
  activeTab: AppTab;
  onChange: (tab: AppTab) => void;
}

const ITEMS: Array<{ id: AppTab; label: string; icon: typeof House }> = [
  { id: 'today', label: 'Сегодня', icon: House },
  { id: 'gym', label: 'Зал', icon: Dumbbell },
  { id: 'coach', label: 'Коч', icon: Sparkles },
  { id: 'food', label: 'Еда', icon: Utensils },
  { id: 'progress', label: 'Прогресс', icon: LineChart },
];

export function BottomNav({ activeTab, onChange }: BottomNavProps) {
  return (
    <nav className="bottom-nav" aria-label="Основная навигация">
      <div className="grid grid-cols-5 h-[68px] items-stretch px-1.5">
        {ITEMS.map((item) => {
          const active = item.id === activeTab;

          if (item.id === 'coach') {
            return (
              <button
                key="coach"
                type="button"
                onClick={() => onChange('coach')}
                aria-label="Коч"
                aria-current={active ? 'page' : undefined}
                className="relative flex flex-col items-center justify-end pb-2.5 h-full min-h-[48px]"
              >
                <span
                  className={`absolute -top-[22px] w-[52px] h-[52px] rounded-full flex items-center justify-center bg-accent text-accent-fg transition-transform duration-200 ${
                    active ? 'scale-105' : 'active:scale-95'
                  }`}
                  style={{
                    boxShadow:
                      '0 0 0 4px rgba(10, 10, 11, 0.92), 0 12px 28px -8px var(--accent-glow), inset 0 1px 0 rgba(255, 255, 255, 0.28)',
                  }}
                >
                  <Sparkles className="w-[21px] h-[21px]" strokeWidth={active ? 2.4 : 2} />
                </span>
                <span
                  className={`text-[10px] font-semibold leading-none transition-colors ${
                    active ? 'text-accent' : 'text-muted'
                  }`}
                >
                  Коч
                </span>
              </button>
            );
          }

          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onChange(item.id)}
              aria-label={item.label}
              aria-current={active ? 'page' : undefined}
              className={`flex flex-col items-center justify-center gap-1 h-full min-h-[48px] rounded-3xl transition-colors ${
                active ? 'text-accent' : 'text-muted'
              }`}
            >
              <span
                className={`flex items-center justify-center w-12 h-7 rounded-full transition-colors duration-200 ${
                  active ? 'bg-accent-soft' : ''
                }`}
              >
                <Icon className="w-[19px] h-[19px]" strokeWidth={active ? 2.3 : 1.8} />
              </span>
              <span className={`text-[10px] leading-none ${active ? 'font-semibold' : 'font-medium'}`}>
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
