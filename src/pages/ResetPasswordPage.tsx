import { useState, type FormEvent } from 'react';
import { useApp } from '../context/AppContext';

export function ResetPasswordPage() {
  const { updatePassword, signOut } = useApp();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 6) {
      setError('Пароль должен быть не короче 6 символов.');
      return;
    }
    if (password !== confirm) {
      setError('Пароли не совпадают.');
      return;
    }
    setBusy(true);
    try {
      const ok = await updatePassword(password);
      if (!ok) setError('Не удалось обновить пароль. Проверь интернет и попробуй ещё раз.');
    } catch {
      setError('Не удалось связаться с сервером. Проверь интернет и попробуй ещё раз.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-[100dvh] flex flex-col justify-center px-5 pt-safe pb-safe page-enter">
      <div className="w-full max-w-sm mx-auto space-y-7 py-8">
        <div className="space-y-6">
          <div className="flex items-center gap-3">
            <div className="logo-mark w-12 h-12 rounded-2xl flex items-center justify-center font-extrabold tracking-widest text-[15px] text-accent">
              AGV
            </div>
            <div className="leading-tight">
              <div className="text-[15px] font-bold">AGV HEALTH</div>
              <div className="text-xs text-muted">Новый пароль</div>
            </div>
          </div>
          <div className="space-y-2">
            <h1 className="text-[32px] font-bold leading-[1.08]">Придумай новый пароль</h1>
            <p className="text-[15px] text-muted leading-relaxed">
              Он понадобится для входа в AGV HEALTH на всех устройствах.
            </p>
          </div>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="card space-y-4">
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-muted">Новый пароль — минимум 6 символов</span>
            <input
              className="field"
              type="password"
              autoComplete="new-password"
              minLength={6}
              required
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-muted">Повтори новый пароль</span>
            <input
              className="field"
              type="password"
              autoComplete="new-password"
              minLength={6}
              required
              placeholder="••••••••"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
          </label>

          {error && (
            <p
              role="alert"
              className="rounded-2xl border px-3.5 py-3 text-[13px] leading-relaxed text-danger"
              style={{ borderColor: 'rgba(255, 93, 93, 0.32)', background: 'rgba(255, 93, 93, 0.08)' }}
            >
              {error}
            </p>
          )}

          <button type="submit" className="btn-primary w-full" disabled={busy}>
            {busy ? 'Сохраняю...' : 'Сохранить новый пароль'}
          </button>

          <button type="button" className="btn-ghost w-full" onClick={() => void signOut()}>
            Отменить и выйти
          </button>
        </form>
      </div>
    </div>
  );
}
