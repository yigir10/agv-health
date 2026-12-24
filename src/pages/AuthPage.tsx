import { useState, type FormEvent } from 'react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';

const NETWORK_ERROR = 'Не удалось связаться с сервером. Проверь интернет и попробуй ещё раз.';

function isNetworkAuthError(err: { name?: string; message?: string } | null | undefined): boolean {
  const text = `${err?.name ?? ''} ${err?.message ?? ''}`.toLowerCase();
  return /fetch|network|offline|timeout|abort|econn|enotfound/.test(text);
}

export function AuthPage() {
  const [isSignUp, setIsSignUp] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sendingReset, setSendingReset] = useState(false);

  const sendReset = async () => {
    const mail = email.trim();
    if (!mail) {
      setError('Сначала введи почту, на которую зарегистрирован аккаунт.');
      setMessage(null);
      return;
    }
    setError(null);
    setMessage(null);
    setSendingReset(true);
    try {
      const { error: err } = await supabase.auth.resetPasswordForEmail(mail, {
        redirectTo: window.location.origin,
      });
      if (err) {
        setError('Не удалось отправить письмо для восстановления.');
      } else {
        setMessage('Письмо для восстановления пароля отправлено. Открой ссылку из письма на этом устройстве.');
      }
    } catch {
      setError(NETWORK_ERROR);
    } finally {
      setSendingReset(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setBusy(true);

    try {
      if (isSignUp) {
        const { error: err } = await supabase.auth.signUp({
          email: email.trim(),
          password,
        });
        if (err) {
          setError(isNetworkAuthError(err) ? NETWORK_ERROR : err.message);
        } else {
          setMessage('Готово! Если включено подтверждение почты — перейди по ссылке в письме.');
        }
      } else {
        const { error: err } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (err) {
          setError(isNetworkAuthError(err) ? NETWORK_ERROR : 'Неверная почта или пароль.');
        }
      }
    } catch {
      setError(NETWORK_ERROR);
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
          <p className="text-sm text-muted">Тренировки, питание и вес</p>
        </div>

        {!isSupabaseConfigured && (
          <div className="card border-danger text-sm space-y-1">
            <p className="font-semibold">База ещё не подключена</p>
            <p className="text-muted">
              Заполни <span className="text-text">.env.local</span> значениями{' '}
              <span className="text-text">VITE_SUPABASE_URL</span> и{' '}
              <span className="text-text">VITE_SUPABASE_PUBLISHABLE_KEY</span>.
            </p>
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="card space-y-3">
          <input
            className="field"
            type="email"
            autoComplete="email"
            required
            placeholder="Электронная почта"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <input
            className="field"
            type="password"
            autoComplete={isSignUp ? 'new-password' : 'current-password'}
            minLength={6}
            required
            placeholder="Пароль (минимум 6 символов)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />

          {error && <p className="text-sm text-danger">{error}</p>}
          {message && <p className="text-sm text-ok">{message}</p>}

          <button type="submit" className="btn-primary w-full" disabled={busy || !isSupabaseConfigured}>
            {busy ? 'Подожди...' : isSignUp ? 'Создать аккаунт' : 'Войти'}
          </button>

          {!isSignUp && (
            <button
              type="button"
              className="w-full min-h-[44px] text-sm text-muted"
              disabled={busy || sendingReset || !isSupabaseConfigured}
              onClick={() => void sendReset()}
            >
              {sendingReset ? 'Отправляю письмо...' : 'Забыли пароль?'}
            </button>
          )}

          <button
            type="button"
            className="w-full min-h-[44px] text-sm text-muted"
            onClick={() => {
              setIsSignUp((v) => !v);
              setError(null);
              setMessage(null);
            }}
          >
            {isSignUp ? 'Уже есть аккаунт? Войти' : 'Нет аккаунта? Зарегистрироваться'}
          </button>
        </form>
      </div>
    </div>
  );
}
