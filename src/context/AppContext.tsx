import type { Session, User } from '@supabase/supabase-js';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { flushOfflineQueue, getQueueCount } from '../lib/offlineQueue';
import { readCache, saveCache } from '../lib/offlineCache';
import { currentTimezone, disablePush } from '../lib/push';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { applyTheme, loadSavedTheme } from '../lib/theme';
import type { Profile } from '../types/database';

interface ToastState {
  message: string;
  tone: 'info' | 'ok' | 'error';
}

interface AppContextValue {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  loading: boolean;
  isOnline: boolean;
  pendingSync: number;
  toast: ToastState | null;
  showToast: (message: string, tone?: 'info' | 'ok' | 'error') => void;
  refreshProfile: () => Promise<void>;
  updateProfile: (patch: Partial<Omit<Profile, 'user_id' | 'updated_at'>>) => Promise<boolean>;
  updatePassword: (password: string) => Promise<boolean>;
  syncNow: () => Promise<void>;
  signOut: () => Promise<void>;
  dataVersion: number;
  recoveryMode: boolean;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
  const [pendingSync, setPendingSync] = useState(0);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [dataVersion, setDataVersion] = useState(0);
  const [recoveryMode, setRecoveryMode] = useState(false);

  const profileRef = useRef<Profile | null>(profile);
  profileRef.current = profile;

  const showToast = useCallback((message: string, tone: 'info' | 'ok' | 'error' = 'info') => {
    setToast({ message, tone });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2800);
    return () => window.clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    applyTheme(loadSavedTheme());
  }, []);

  const refreshProfile = useCallback(async () => {
    const uid = session?.user?.id;
    if (!isSupabaseConfigured || !uid) return;
    const applyCachedProfile = () => {
      const cached = readCache<Profile>(uid, 'profile');
      if (cached) {
        setProfile(cached);
        applyTheme(cached.theme);
      }
    };
    const applyProfile = async (p: Profile): Promise<void> => {
      const tz = currentTimezone();
      if (tz && p.timezone !== tz) {
        const next = { ...p, timezone: tz };
        setProfile(next);
        applyTheme(next.theme);
        saveCache(uid, 'profile', next);
        const { error: tzErr } = await supabase
          .from('profiles')
          .update({ timezone: tz, updated_at: new Date().toISOString() })
          .eq('user_id', uid);
        if (tzErr) {
          console.error('Не удалось сохранить часовой пояс:', tzErr.message);
        }
      } else {
        setProfile(p);
        applyTheme(p.theme);
        saveCache(uid, 'profile', p);
      }
    };
    if (!navigator.onLine) {
      applyCachedProfile();
      return;
    }
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('user_id', uid)
      .maybeSingle();

    if (error) {
      applyCachedProfile();
      return;
    }
    if (data) {
      const p = data as Profile;
      await applyProfile(p);
    } else {
      const { data: created } = await supabase
        .from('profiles')
        .upsert({ user_id: uid }, { onConflict: 'user_id' })
        .select('*')
        .single();
      if (created) {
        const p = created as Profile;
        await applyProfile(p);
      }
    }
  }, [session?.user?.id]);

  const syncNow = useCallback(async () => {
    const uid = session?.user?.id;
    if (!uid || !isSupabaseConfigured) {
      setPendingSync(uid ? getQueueCount(uid) : 0);
      return;
    }
    const { synced, dropped, remaining } = await flushOfflineQueue(uid);
    setPendingSync(remaining);
    if (synced > 0) {
      setDataVersion((v) => v + 1);
      await refreshProfile();
      showToast(
        dropped > 0
          ? `Синхронизировано: ${synced}. Отброшено с ошибкой: ${dropped}`
          : `Синхронизировано записей: ${synced}`,
        dropped > 0 ? 'info' : 'ok',
      );
    } else if (dropped > 0) {
      showToast(`Не удалось отправить ${dropped} записей из очереди (ошибка данных)`, 'error');
    }
  }, [session?.user?.id, showToast, refreshProfile]);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }

    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session ?? null);
      setLoading(false);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession ?? null);
      if (event === 'PASSWORD_RECOVERY') setRecoveryMode(true);
      if (!nextSession) {
        setProfile(null);
        setRecoveryMode(false);
      }
    });

    return () => sub.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (session?.user) {
      void refreshProfile();
      void syncNow();
    }
  }, [session?.user, refreshProfile, syncNow]);

  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      void syncNow();
    };
    const onOffline = () => setIsOnline(false);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        setIsOnline(navigator.onLine);
        setDataVersion((v) => v + 1);
        void syncNow();
      }
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [syncNow]);

  const updateProfile = useCallback(
    async (patch: Partial<Omit<Profile, 'user_id' | 'updated_at'>>): Promise<boolean> => {
      if (!session?.user) return false;
      const prevProfile = profileRef.current;
      const prevTheme = loadSavedTheme();
      if (patch.theme) {
        applyTheme(patch.theme);
      }
      setProfile((prev) => (prev ? { ...prev, ...patch } : prev));
      const { data, error } = await supabase
        .from('profiles')
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq('user_id', session.user.id)
        .select('*')
        .single();

      if (error) {
        setProfile(prevProfile);
        if (patch.theme) applyTheme(prevTheme);
        showToast('Не удалось сохранить настройки', 'error');
        return false;
      }

      if (data) {
        const p = data as Profile;
        setProfile(p);
        applyTheme(p.theme);
        saveCache(session.user.id, 'profile', p);
      }
      return true;
    },
    [session?.user, showToast],
  );

  const updatePassword = useCallback(
    async (password: string): Promise<boolean> => {
      if (!session?.user) return false;
      if (password.length < 6) {
        showToast('Пароль должен быть не короче 6 символов', 'info');
        return false;
      }
      const { error } = await supabase.auth.updateUser({ password });
      if (error) {
        showToast(error.message || 'Не удалось обновить пароль', 'error');
        return false;
      }
      setRecoveryMode(false);
      showToast('Пароль обновлён', 'ok');
      return true;
    },
    [session?.user, showToast],
  );

  const signOut = useCallback(async () => {
    try {
      await Promise.race([
        disablePush(),
        new Promise<void>((resolve) => window.setTimeout(resolve, 2500)),
      ]);
    } catch {
      // даже если отписка не удалась — выходим из аккаунта
    }
    await supabase.auth.signOut();
    setSession(null);
    setProfile(null);
    setPendingSync(0);
  }, []);

  return (
    <AppContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        profile,
        loading,
        isOnline,
        pendingSync,
        toast,
        showToast,
        refreshProfile,
        updateProfile,
        updatePassword,
        syncNow,
        signOut,
        dataVersion,
        recoveryMode,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp должен вызываться внутри AppProvider');
  }
  return ctx;
}
