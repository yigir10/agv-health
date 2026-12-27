import { CircleAlert, CircleCheck, Info } from 'lucide-react';
import { useApp } from '../context/AppContext';

export function Toast() {
  const { toast } = useApp();
  if (!toast) return null;

  const tone =
    toast.tone === 'error'
      ? { icon: CircleAlert, color: 'text-danger', border: 'rgba(255, 93, 93, 0.38)' }
      : toast.tone === 'ok'
        ? { icon: CircleCheck, color: 'text-ok', border: 'rgba(61, 220, 132, 0.38)' }
        : { icon: Info, color: 'text-accent', border: 'var(--border-strong)' };
  const Icon = tone.icon;

  return (
    <div className="fixed top-0 inset-x-0 z-[60] flex justify-center pointer-events-none px-4 pt-safe">
      <div
        role="status"
        className={`toast-pop max-w-md w-full sm:w-auto border rounded-2xl pl-3.5 pr-4 py-3 text-sm font-medium flex items-center gap-2.5 ${tone.color}`}
        style={{
          background: 'rgba(26, 28, 32, 0.95)',
          borderColor: tone.border,
          boxShadow: 'var(--shadow-float)',
          backdropFilter: 'blur(20px)',
          WebkitBackdropFilter: 'blur(20px)',
        }}
      >
        <Icon className="w-[18px] h-[18px] shrink-0" strokeWidth={2.2} />
        <span className="min-w-0 text-text">{toast.message}</span>
      </div>
    </div>
  );
}
