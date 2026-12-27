import { CloudUpload, WifiOff } from 'lucide-react';
import { useApp } from '../context/AppContext';

export function SyncBanner() {
  const { isOnline, pendingSync } = useApp();
  if (isOnline && pendingSync === 0) return null;
  return (
    <div className="flex items-center gap-2.5 rounded-2xl border border-border bg-surface-2 px-3.5 py-2.5 text-[13px] text-text-soft">
      {isOnline ? (
        <CloudUpload className="w-4 h-4 shrink-0 text-accent" strokeWidth={2.2} />
      ) : (
        <WifiOff className="w-4 h-4 shrink-0 text-accent" strokeWidth={2.2} />
      )}
      <span>
        {!isOnline
          ? 'Оффлайн-режим — записи отправятся при появлении сети.'
          : `Ждут синхронизации: ${pendingSync}`}
      </span>
    </div>
  );
}
