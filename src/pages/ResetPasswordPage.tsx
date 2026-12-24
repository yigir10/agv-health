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
      if (!ok) setError('Не удалось обновить пароль. Попробуй ещё раз.');
    } catch {
      setError('Не удалось связаться с сервером. Проверь интернет и попробуй ещё раз.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-6 pt-safe pb-safe page-enter">
      <div className="w-full max-w-sm space-y-6">
        <div className="text-center space-y-2">
          <div className="logo-mark w-16 h-16 rounded-[22px] mx-auto flex items-center justify-center font-extrabold tracking-wider text-xl text-accent">
            AGV
          </div>
          <h1 className="text-2xl font-bold tracking-tight">AGV HEALTH</h1>
          <p className="text-sm text-muted">Восстановление пароля</p>
          <p className="text-sm text-muted">Придумай новый пароль для входа в AGV HEALTH.</p>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="card space-y-3">
          <input
            className="field"
            type="password"
            autoComplete="new-password"
            minLength={6}
            required
            placeholder="Новый пароль (минимум 6 символов)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <input
            className="field"
            type="password"
            autoComplete="new-password"
            minLength={6}
            required
            placeholder="Повтори новый пароль"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />

          {error && <p className="text-sm text-danger">{error}</p>}

          <button type="submit" className="btn-primary w-full" disabled={busy}>
            {busy ? 'Сохраняю...' : 'Сохранить новый пароль'}
          </button>

          <button
            type="button"
            className="w-full min-h-[44px] text-sm text-muted"
            onClick={() => void signOut()}
          >
            Отменить и выйти
          </button>
        </form>
      </div>
    </div>
  );
}
