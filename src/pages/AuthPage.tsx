import { useState, type FormEvent } from 'react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';

const NETWORK_ERROR = 'Не удалось связаться с сервером. Проверь интернет и попробуй ещё раз.';

function isNetworkAuthError(err: { name?: string; message?: string } | null | undefined): boolean {
  const text = `${err?.name ?? ''} ${err?.message ?? ''}`.toLowerCase();
  return /fetch|network|offline|timeout|abort|econn|enotfound/.test(text);
}

function translateAuthError(err: { name?: string; message?: string } | null | undefined): string {
  if (isNetworkAuthError(err)) return NETWORK_ERROR;
  const msg = (err?.message ?? '').toLowerCase();
  if (msg.includes('already registered') || msg.includes('already exists')) {
    return 'Эта почта уже зарегистрирована. Попробуй войти или восстановить пароль.';
  }
  if (msg.includes('invalid email') || msg.includes('unable to validate email')) {
    return 'Некорректный адрес почты.';
  }
  if (msg.includes('password should be at least') || msg.includes('weak password')) {
    return 'Пароль слишком простой — нужно минимум 6 символов.';
  }
  if (msg.includes('rate limit') || msg.includes('too many requests')) {
    return 'Слишком много попыток. Подожди пару минут и попробуй снова.';
  }
  if (msg.includes('email not confirmed')) {
    return 'Сначала подтверди почту по ссылке из письма.';
  }
  return 'Не удалось выполнить запрос. Проверь данные и попробуй ещё раз.';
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
        setError(
          isNetworkAuthError(err)
            ? NETWORK_ERROR
            : translateAuthError(err),
        );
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
          setError(translateAuthError(err));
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
    <div className="min-h-[100dvh] flex flex-col justify-center px-5 pt-safe pb-safe page-enter">
      <div className="w-full max-w-sm mx-auto space-y-7 py-8">
        <div className="space-y-6">
          <div className="flex items-center gap-3">
            <div className="logo-mark w-12 h-12 rounded-2xl flex items-center justify-center font-extrabold tracking-widest text-[15px] text-accent">
              AGV
            </div>
            <div className="leading-tight">
              <div className="text-[15px] font-bold">AGV HEALTH</div>
              <div className="text-xs text-muted">Тренировки · Питание · Вес</div>
            </div>
          </div>
          <div className="space-y-2">
            <h1 className="text-[32px] font-bold leading-[1.08]">
              {isSignUp ? 'Создай аккаунт' : 'С возвращением'}
            </h1>
            <p className="text-[15px] text-muted leading-relaxed">
              {isSignUp
                ? 'Пара шагов — и можно вести дневник питания, тренировки и прогресс.'
                : 'Войди, чтобы продолжить вести дневник, тренировки и вес.'}
            </p>
          </div>
        </div>

        <div className="segmented grid-cols-2" role="tablist" aria-label="Вход или регистрация">
          <button
            type="button"
            role="tab"
            aria-selected={!isSignUp}
            className={`segmented-item ${!isSignUp ? 'segmented-item-active' : ''}`}
            onClick={() => {
              setIsSignUp(false);
              setError(null);
              setMessage(null);
            }}
          >
            Вход
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={isSignUp}
            className={`segmented-item ${isSignUp ? 'segmented-item-active' : ''}`}
            onClick={() => {
              setIsSignUp(true);
              setError(null);
              setMessage(null);
            }}
          >
            Регистрация
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="card space-y-4">
          {!isSupabaseConfigured && (
            <div
              className="rounded-2xl border px-3.5 py-3 text-[13px] space-y-1"
              style={{ borderColor: 'rgba(255, 93, 93, 0.32)', background: 'rgba(255, 93, 93, 0.08)' }}
            >
              <p className="font-semibold text-text">База ещё не подключена</p>
              <p className="text-muted leading-relaxed">
                Заполни <span className="text-text">.env.local</span> значениями{' '}
                <span className="text-text">VITE_SUPABASE_URL</span> и{' '}
                <span className="text-text">VITE_SUPABASE_PUBLISHABLE_KEY</span>.
              </p>
            </div>
          )}

          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-muted">Почта</span>
            <input
              className="field"
              type="email"
              inputMode="email"
              autoComplete="email"
              required
              placeholder="name@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-muted">
              {isSignUp ? 'Пароль — минимум 6 символов' : 'Пароль'}
            </span>
            <input
              className="field"
              type="password"
              autoComplete={isSignUp ? 'new-password' : 'current-password'}
              minLength={6}
              required
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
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
          {message && (
            <p
              role="status"
              className="rounded-2xl border px-3.5 py-3 text-[13px] leading-relaxed text-ok"
              style={{ borderColor: 'rgba(61, 220, 132, 0.32)', background: 'rgba(61, 220, 132, 0.08)' }}
            >
              {message}
            </p>
          )}

          <button
            type="submit"
            className="btn-primary w-full"
            disabled={busy || !isSupabaseConfigured}
          >
            {busy ? 'Подожди...' : isSignUp ? 'Создать аккаунт' : 'Войти'}
          </button>

          {!isSignUp && (
            <button
              type="button"
              className="btn-ghost w-full"
              disabled={busy || sendingReset || !isSupabaseConfigured}
              onClick={() => void sendReset()}
            >
              {sendingReset ? 'Отправляю письмо...' : 'Забыли пароль?'}
            </button>
          )}
        </form>

        <p className="text-center text-xs text-faint leading-relaxed">
          Данные видны только тебе — вход по почте и паролю.
        </p>
      </div>
    </div>
  );
}
