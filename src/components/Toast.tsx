import { useApp } from '../context/AppContext';

export function Toast() {
  const { toast } = useApp();
  if (!toast) return null;

  const toneClass =
    toast.tone === 'error'
      ? 'border-danger text-text'
      : toast.tone === 'ok'
        ? 'border-ok text-text'
        : 'border-border text-text';

  return (
    <div className="fixed top-4 inset-x-4 z-50 flex justify-center pointer-events-none pt-safe">
      <div
        className={`max-w-md bg-surface-2 border ${toneClass} rounded-xl px-4 py-2.5 text-sm font-medium shadow-none`}
      >
        {toast.message}
      </div>
    </div>
  );
}
