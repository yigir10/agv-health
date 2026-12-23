import { Dumbbell, Home, LineChart, Sparkles, Utensils } from 'lucide-react';
import type { AppTab } from '../types/database';

interface BottomNavProps {
  activeTab: AppTab;
  onChange: (tab: AppTab) => void;
}

const ITEMS: Array<{ id: AppTab; label: string; icon: typeof Home }> = [
  { id: 'today', label: 'Сегодня', icon: Home },
  { id: 'gym', label: 'Зал', icon: Dumbbell },
  { id: 'coach', label: 'Коч', icon: Sparkles },
  { id: 'food', label: 'Еда', icon: Utensils },
  { id: 'progress', label: 'Прогресс', icon: LineChart },
];

export function BottomNav({ activeTab, onChange }: BottomNavProps) {
  return (
    <nav className="bottom-nav fixed bottom-0 inset-x-0 z-40 border-t border-border">
      <div className="max-w-lg mx-auto grid grid-cols-5 h-16 items-stretch">
        {ITEMS.map((item) => {
          const active = item.id === activeTab;
          if (item.id === 'coach') {
            return (
              <button
                key="coach"
                type="button"
                onClick={() => onChange('coach')}
                aria-label="Коч"
                className="relative flex flex-col items-center justify-end pb-1.5 h-full"
              >
                <span
                  className={`absolute -top-5 w-14 h-14 rounded-full flex items-center justify-center border-4 border-bg bg-accent text-accent-fg transition-all duration-200 ${
                    active ? 'scale-105' : 'active:scale-95'
                  }`}
                  style={{
                    boxShadow: '0 0 0 4px var(--accent-soft), 0 10px 24px -6px var(--accent-glow)',
                  }}
                >
                  <Sparkles className="w-6 h-6" strokeWidth={active ? 2.3 : 2} />
                </span>
                <span
                  className={`text-[10px] font-semibold leading-none mt-[3.4rem] transition-colors ${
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
              className={`flex flex-col items-center justify-center gap-1 min-h-[48px] transition-colors ${
                active ? 'text-accent' : 'text-muted'
              }`}
            >
              <span
                className={`flex items-center justify-center w-11 h-7 rounded-full transition-all duration-200 ${
                  active ? 'bg-accent-soft' : 'bg-transparent'
                }`}
              >
                <Icon className="w-[18px] h-[18px]" strokeWidth={active ? 2.3 : 1.8} />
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
