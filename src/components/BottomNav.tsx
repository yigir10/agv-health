import { Dumbbell, Home, LineChart, Settings, Utensils } from 'lucide-react';
import type { AppTab } from '../types/database';

interface BottomNavProps {
  activeTab: AppTab;
  onChange: (tab: AppTab) => void;
  onOpenSettings: () => void;
}

const ITEMS: Array<{ id: AppTab; label: string; icon: typeof Home }> = [
  { id: 'today', label: 'Сегодня', icon: Home },
  { id: 'gym', label: 'Зал', icon: Dumbbell },
  { id: 'food', label: 'Еда', icon: Utensils },
  { id: 'progress', label: 'Прогресс', icon: LineChart },
];

export function BottomNav({ activeTab, onChange, onOpenSettings }: BottomNavProps) {
  return (
    <nav className="fixed bottom-0 inset-x-0 z-40 bg-bg/95 backdrop-blur-md border-t border-border">
      <div className="max-w-lg mx-auto grid grid-cols-5 h-16">
        {ITEMS.map((item) => {
          const Icon = item.icon;
          const active = item.id === activeTab;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onChange(item.id)}
              className={`flex flex-col items-center justify-center gap-0.5 min-h-[48px] transition-colors ${
                active ? 'text-accent' : 'text-muted'
              }`}
            >
              <Icon className="w-[18px] h-[18px]" strokeWidth={active ? 2.3 : 1.8} />
              <span className="text-[10px] font-medium leading-none">{item.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={onOpenSettings}
          className="flex flex-col items-center justify-center gap-0.5 min-h-[48px] text-muted transition-colors"
        >
          <Settings className="w-[18px] h-[18px]" strokeWidth={1.8} />
          <span className="text-[10px] font-medium leading-none">Настройки</span>
        </button>
      </div>
    </nav>
  );
}
