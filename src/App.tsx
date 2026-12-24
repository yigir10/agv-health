import { useEffect, useState } from 'react';
import { BottomNav } from './components/BottomNav';
import { Toast } from './components/Toast';
import { useApp } from './context/AppContext';
import { AuthPage } from './pages/AuthPage';
import { CoachPage } from './pages/CoachPage';
import { FoodPage } from './pages/FoodPage';
import { GymPage } from './pages/GymPage';
import { ProgressPage } from './pages/ProgressPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import { SettingsPage } from './pages/SettingsPage';
import { TodayPage } from './pages/TodayPage';
import type { AppTab } from './types/database';

const ACTIVE_TAB_KEY = 'agv-health:active-tab';
const APP_TABS: AppTab[] = ['today', 'gym', 'food', 'progress', 'coach'];

function loadSavedTab(): AppTab {
  try {
    const raw = localStorage.getItem(ACTIVE_TAB_KEY);
    if (raw && (APP_TABS as string[]).includes(raw)) return raw as AppTab;
  } catch {
    // ignore storage errors
  }
  return 'today';
}

export default function App() {
  const { session, loading, recoveryMode } = useApp();
  const [activeTab, setActiveTab] = useState<AppTab>(loadSavedTab);
  const [showSettings, setShowSettings] = useState(false);
  const [foodQuickAdd, setFoodQuickAdd] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(ACTIVE_TAB_KEY, activeTab);
    } catch {
      // ignore storage errors
    }
  }, [activeTab]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center page-enter">
        <div className="logo-mark logo-pulse w-16 h-16 rounded-[22px] flex items-center justify-center text-xl font-extrabold tracking-widest text-accent">
          AGV
        </div>
      </div>
    );
  }

  if (recoveryMode) {
    return (
      <>
        <Toast />
        <ResetPasswordPage />
      </>
    );
  }

  if (!session) {
    return (
      <>
        <Toast />
        <AuthPage />
      </>
    );
  }

  if (showSettings) {
    return (
      <>
        <Toast />
        <SettingsPage onBack={() => setShowSettings(false)} />
      </>
    );
  }

  return (
    <>
      <Toast />
      {activeTab === 'today' && (
        <TodayPage
          onNavigate={setActiveTab}
          onOpenSettings={() => setShowSettings(true)}
          onAddFood={() => {
            setFoodQuickAdd(true);
            setActiveTab('food');
          }}
        />
      )}
      {activeTab === 'gym' && <GymPage />}
      {activeTab === 'food' && (
        <FoodPage quickAdd={foodQuickAdd} onQuickAddHandled={() => setFoodQuickAdd(false)} />
      )}
      {activeTab === 'progress' && <ProgressPage />}
      {activeTab === 'coach' && <CoachPage />}
      <BottomNav activeTab={activeTab} onChange={setActiveTab} />
    </>
  );
}
