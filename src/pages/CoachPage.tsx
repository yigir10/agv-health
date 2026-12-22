import { Send, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { SyncBanner } from '../components/SyncBanner';
import { useApp } from '../context/AppContext';
import {
  askCoach,
  clearCoachMessages,
  loadCoachMessages,
  type CoachMessage,
} from '../lib/coach';

const SUGGESTIONS = [
  'Составь план тренировок на неделю',
  'Как мне добрать белок?',
  'Проанализируй мой вес за месяц',
  'Что съесть до и после тренировки?',
];

export function CoachPage() {
  const { user, showToast } = useApp();
  const [messages, setMessages] = useState<CoachMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const loadMessages = useCallback(async () => {
    try {
      const rows = await loadCoachMessages();
      setMessages(rows);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не удалось загрузить чат', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    if (user) void loadMessages();
  }, [user, loadMessages]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'end' });
  }, [messages, sending]);

  const send = async (raw?: string) => {
    const text = (raw ?? input).trim();
    if (!user || !text || sending) return;
    setInput('');
    const optimistic: CoachMessage = {
      id: `temp-${Date.now()}`,
      user_id: user.id,
      role: 'user',
      content: text,
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimistic]);
    setSending(true);
    try {
      await askCoach(text);
      await loadMessages();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не удалось получить ответ', 'error');
      await loadMessages();
    } finally {
      setSending(false);
    }
  };

  const clearChat = async () => {
    if (!window.confirm('Очистить весь чат с коучем?')) return;
    try {
      await clearCoachMessages();
      setMessages([]);
      showToast('Чат очищен', 'ok');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не удалось очистить чат', 'error');
    }
  };

  return (
    <div className="max-w-lg mx-auto w-full px-4 pt-4 pt-safe" style={{ height: 'calc(100dvh - 4rem)' }}>
      <div className="flex flex-col h-full min-h-0">
        <header className="flex items-center justify-between gap-2 pb-2">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold">Коуч</h1>
            <p className="text-[11px] text-muted">
              ИИ-тренер видит твой вес, еду, тренировки и расписание
            </p>
          </div>
          <button
            type="button"
            onClick={() => void clearChat()}
            disabled={sending || messages.length === 0}
            className="w-11 h-11 shrink-0 rounded-xl bg-surface border border-border flex items-center justify-center text-muted disabled:opacity-40"
            aria-label="Очистить чат"
          >
            <Trash2 className="w-5 h-5" />
          </button>
        </header>

        <SyncBanner />

        <div className="flex-1 overflow-y-auto space-y-3 py-3">
          {loading ? (
            <div className="text-center text-sm text-muted py-8">Загружаю чат...</div>
          ) : messages.length === 0 ? (
            <div className="space-y-3">
              <div className="card text-sm text-muted">
                Привет! Я твой ИИ-коуч. Спроси о тренировках, питании или весе — я вижу твои данные в AGV HEALTH и помню прошлые сообщения.
              </div>
              <div className="space-y-2">
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    className="w-full text-left bg-surface-2 border border-border rounded-xl px-3.5 py-3 text-sm"
                    onClick={() => void send(s)}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((m) => (
              <div key={m.id} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm whitespace-pre-wrap break-words ${
                    m.role === 'user'
                      ? 'bg-accent text-accent-fg'
                      : 'bg-surface border border-border text-text'
                  }`}
                >
                  {m.content}
                </div>
              </div>
            ))
          )}
          {sending && (
            <div className="flex justify-start">
              <div className="rounded-2xl px-3.5 py-2.5 text-sm bg-surface border border-border text-muted">
                Думаю...
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        <div className="pt-2 pb-2 border-t border-border flex items-end gap-2">
          <textarea
            className="field flex-1 resize-none py-2.5 max-h-28 min-h-[46px]"
            rows={1}
            placeholder="Напиши вопрос коучу..."
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={sending}
          />
          <button
            type="button"
            className="btn-primary shrink-0 w-[46px] px-0"
            disabled={sending || !input.trim()}
            onClick={() => void send()}
            aria-label="Отправить"
          >
            <Send className="w-5 h-5" />
          </button>
        </div>
      </div>
    </div>
  );
}
