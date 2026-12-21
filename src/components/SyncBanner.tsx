import { WifiOff } from 'lucide-react';
import { useApp } from '../context/AppContext';

export function SyncBanner() {
  const { isOnline, pendingSync } = useApp();
  if (isOnline && pendingSync === 0) return null;
  return (
    <div className="bg-surface-2 border border-border rounded-xl px-3.5 py-2.5 flex items-center gap-2 text-xs text-muted">
      <WifiOff className="w-4 h-4 shrink-0" />
      <span>
        {!isOnline
          ? 'Оффлайн-режим — записи отправятся при появлении сети.'
          : `Ждут синхронизации: ${pendingSync}`}
      </span>
    </div>
  );
}