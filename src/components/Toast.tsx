import { useApp } from '../context/AppContext';

export function Toast() {
  const { toast } = useApp();
  if (!toast) return null;

  const tone =
    toast.tone === 'error'
      ? { border: 'border-danger', dot: 'bg-danger' }
      : toast.tone === 'ok'
        ? { border: 'border-ok', dot: 'bg-ok' }
        : { border: 'border-border', dot: 'bg-accent' };

  return (
    <div className="fixed top-4 inset-x-4 z-[60] flex justify-center pointer-events-none pt-safe">
      <div
        className={`toast-pop max-w-md bg-surface-2 border ${tone.border} rounded-2xl px-4 py-3 text-sm font-medium shadow-2xl shadow-black/50 flex items-center gap-2.5`}
      >
        <span className={`w-2 h-2 rounded-full shrink-0 ${tone.dot}`} />
        {toast.message}
      </div>
    </div>
  );
}
