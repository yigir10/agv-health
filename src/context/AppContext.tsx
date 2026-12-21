import type { Session, User } from '@supabase/supabase-js';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { flushOfflineQueue, getQueueCount } from '../lib/offlineQueue';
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
  syncNow: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
  const [pendingSync, setPendingSync] = useState(() => getQueueCount());
  const [toast, setToast] = useState<ToastState | null>(null);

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
    if (!isSupabaseConfigured || !session?.user) return;
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('user_id', session.user.id)
      .maybeSingle();

    if (error) return;
    if (data) {
      const p = data as Profile;
      setProfile(p);
      applyTheme(p.theme);
    } else {
      const { data: created } = await supabase
        .from('profiles')
        .upsert({ user_id: session.user.id }, { onConflict: 'user_id' })
        .select('*')
        .single();
      if (created) {
        const p = created as Profile;
        setProfile(p);
        applyTheme(p.theme);
      }
    }
  }, [session?.user]);

  const syncNow = useCallback(async () => {
    const uid = session?.user?.id;
    if (!uid || !isSupabaseConfigured) {
      setPendingSync(getQueueCount());
      return;
    }
    const { synced, remaining } = await flushOfflineQueue(uid);
    setPendingSync(remaining);
    if (synced > 0) {
      await refreshProfile();
      showToast(`Синхронизировано записей: ${synced}`, 'ok');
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

    const { data: sub } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession ?? null);
      if (!nextSession) {
        setProfile(null);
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
        showToast('Не удалось сохранить настройки', 'error');
        return false;
      }

      if (data) {
        const p = data as Profile;
        setProfile(p);
        applyTheme(p.theme);
      }
      return true;
    },
    [session?.user, showToast],
  );

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    setSession(null);
    setProfile(null);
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
        syncNow,
        signOut,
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
