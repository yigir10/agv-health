import { Brain, Send, Trash2 } from 'lucide-react';
import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { SyncBanner } from '../components/SyncBanner';
import { useApp } from '../context/AppContext';
import { formatRuDate } from '../lib/dates';
import {
  addMemory,
  askCoach,
  clearCoachMessages,
  deleteMemory,
  loadCoachMessages,
  loadMemories,
  type CoachMemory,
  type CoachMessage,
} from '../lib/coach';

const SUGGESTIONS = [
  'Составь план тренировок на неделю',
  'Запиши мой вес 82 кг',
  'Как мне добрать белок?',
  'Проанализируй мой вес за месяц',
  'Что съесть на ужин?',
  'Придумай тренировку на сегодня',
];

function sizeKb(parts: string[]): string {
  const bytes = new Blob(parts).size;
  return `${(bytes / 1024).toFixed(1)} КБ`;
}

function renderInlineBold(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={i}>{part.slice(2, -2)}</strong>;
    }
    return <Fragment key={i}>{part}</Fragment>;
  });
}

function renderCoachText(text: string): ReactNode {
  return text.split('\n').map((line, i) => (
    <Fragment key={i}>
      {i > 0 && <br />}
      {renderInlineBold(line)}
    </Fragment>
  ));
}

export function CoachPage() {
  const { user, showToast, dataVersion } = useApp();
  const [messages, setMessages] = useState<CoachMessage[]>([]);
  const [memories, setMemories] = useState<CoachMemory[]>([]);
  const [panelOpen, setPanelOpen] = useState(false);
  const [newFact, setNewFact] = useState('');
  const [savingFact, setSavingFact] = useState(false);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [streamText, setStreamText] = useState('');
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

  const loadAllMemories = useCallback(async () => {
    try {
      const rows = await loadMemories();
      setMemories(rows);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не удалось загрузить память', 'error');
    }
  }, [showToast]);

  useEffect(() => {
    if (user) {
      void loadMessages();
      void loadAllMemories();
    }
  }, [user, loadMessages, loadAllMemories, dataVersion]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'end' });
  }, [messages, sending, streamText]);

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
    setStreamText('');
    try {
      await askCoach(text, (chunk) => {
        setStreamText((prev) => prev + chunk);
      });
      await loadMessages();
      await loadAllMemories();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не удалось получить ответ', 'error');
      await loadMessages();
    } finally {
      setSending(false);
      setStreamText('');
    }
  };

  const clearChat = async () => {
    if (!window.confirm('Очистить весь чат с кочем?')) return;
    try {
      await clearCoachMessages();
      setMessages([]);
      showToast('Чат очищен', 'ok');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не удалось очистить чат', 'error');
    }
  };

  const submitFact = async () => {
    const text = newFact.trim();
    if (!text || savingFact) return;
    setSavingFact(true);
    try {
      await addMemory(text);
      setNewFact('');
      await loadAllMemories();
      showToast('Факт добавлен', 'ok');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не удалось добавить факт', 'error');
    } finally {
      setSavingFact(false);
    }
  };

  const removeFact = async (id: string) => {
    try {
      await deleteMemory(id);
      await loadAllMemories();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не удалось удалить факт', 'error');
    }
  };

  const userCount = messages.filter((m) => m.role === 'user').length;
  const assistantCount = messages.length - userCount;
  const tokenSum = messages.reduce((acc, m) => acc + (m.tokens ?? 0), 0);
  const tokenCounted = messages.filter((m) => m.role === 'assistant' && (m.tokens ?? 0) > 0);
  const tokenAvg = tokenCounted.length
    ? Math.round(tokenCounted.reduce((acc, m) => acc + (m.tokens ?? 0), 0) / tokenCounted.length)
    : 0;
  const firstDate = messages.length > 0 ? formatRuDate(messages[0].created_at.slice(0, 10)) : 'Пока нет сообщений';

  return (
    <div className="max-w-lg mx-auto w-full px-4 pt-4 pt-safe page-enter" style={{ height: 'calc(100dvh - 4rem - env(safe-area-inset-bottom, 0px))' }}>
      <div className="flex flex-col h-full min-h-0">
        <header className="flex items-center justify-between gap-2 pb-2">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold">Коч</h1>
            <p className="text-[11px] text-muted">Видит твои данные и меняет записи</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPanelOpen((v) => !v)}
              className="w-11 h-11 shrink-0 rounded-xl bg-surface border border-border flex items-center justify-center text-muted disabled:opacity-40"
              aria-label="Память и статистика"
            >
              <Brain className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => void clearChat()}
              disabled={sending || messages.length === 0}
              className="w-11 h-11 shrink-0 rounded-xl bg-surface border border-border flex items-center justify-center text-muted disabled:opacity-40"
              aria-label="Очистить чат"
            >
              <Trash2 className="w-5 h-5" />
            </button>
          </div>
        </header>

        <SyncBanner />

        {panelOpen ? (
          <div className="flex-1 overflow-y-auto py-3 space-y-3">
            <div className="card space-y-1.5">
              <h2 className="text-sm font-semibold">Статистика чата</h2>
              <div className="flex justify-between text-sm">
                <span className="text-muted">Всего сообщений</span>
                <span className="tabular-nums">{messages.length}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-muted">Твоих</span>
                <span className="tabular-nums">{userCount}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-muted">Сообщений коча</span>
                <span className="tabular-nums">{assistantCount}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-muted">Объём текста</span>
                <span className="tabular-nums">{sizeKb(messages.map((m) => m.content))}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-muted">Токенов всего</span>
                <span className="tabular-nums">{tokenSum}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-muted">Токенов в среднем на ответ</span>
                <span className="tabular-nums">{tokenAvg}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-muted">Первое сообщение</span>
                <span className="tabular-nums">{firstDate}</span>
              </div>
            </div>

            <div className="card space-y-2">
              <h2 className="text-sm font-semibold">Память</h2>
              <p className="text-xs text-muted">
                {memories.length} из 50 · {sizeKb(memories.map((m) => m.content))}
              </p>
              {memories.length === 0 ? (
                <p className="text-sm text-muted">
                  Коч пока ничего о тебе не запомнил. Он сам запоминает важное из разговоров — цели,
                  травмы, любимые продукты, распорядок.
                </p>
              ) : (
                <ul className="space-y-2">
                  {memories.map((m) => (
                    <li
                      key={m.id}
                      className="flex items-start gap-2 bg-surface-2 border border-border rounded-xl px-3 py-2"
                    >
                      <span className="flex-1 text-sm break-words">{m.content}</span>
                      <button
                        type="button"
                        onClick={() => void removeFact(m.id)}
                        className="shrink-0 w-11 h-11 rounded-lg flex items-center justify-center text-muted"
                        aria-label="Удалить факт"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  className="field flex-1"
                  maxLength={300}
                  placeholder="Новый факт..."
                  value={newFact}
                  onChange={(e) => setNewFact(e.target.value)}
                />
                <button
                  type="button"
                  className="btn-primary shrink-0 px-3 min-h-[44px]"
                  disabled={savingFact || !newFact.trim()}
                  onClick={() => void submitFact()}
                >
                  Добавить
                </button>
              </div>
            </div>

            <button
              type="button"
              className="btn-primary w-full"
              onClick={() => setPanelOpen(false)}
            >
              Назад к чату
            </button>
          </div>
        ) : (
          <>
            <div className="flex-1 overflow-y-auto space-y-3 py-3">
              {loading ? (
                <div className="space-y-3">
                  <div className="flex justify-end">
                    <div className="skeleton h-10 w-2/5" />
                  </div>
                  <div className="flex justify-start">
                    <div className="skeleton h-24 w-4/5" />
                  </div>
                  <div className="flex justify-end">
                    <div className="skeleton h-10 w-1/3" />
                  </div>
                </div>
              ) : messages.length === 0 ? (
                <div className="space-y-3">
                  <div className="card text-sm text-muted">
                    Привет! Я твой ИИ-тренер. Могу разобрать тренировки, питание и вес, записать еду, вес или тренировку, поменять расписание и найти что-то в интернете.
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
                      {renderCoachText(m.content)}
                    </div>
                  </div>
                ))
              )}
              {sending && (
                <div className="flex justify-start">
                  <div className="max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm bg-surface border border-border text-text whitespace-pre-wrap break-words">
                    {streamText ? (
                      renderCoachText(streamText)
                    ) : (
                      <span className="inline-flex items-center gap-1 py-1" aria-label="Коч печатает">
                        <span className="typing-dot" />
                        <span className="typing-dot" />
                        <span className="typing-dot" />
                      </span>
                    )}
                  </div>
                </div>
              )}
              <div ref={bottomRef} />
            </div>

            {messages.length > 0 && !sending && (
              <div className="flex gap-2 overflow-x-auto no-scrollbar pb-2 -mx-4 px-4">
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    className="shrink-0 min-h-[44px] px-3 rounded-xl bg-surface-2 border border-border text-xs text-muted"
                    onClick={() => void send(s)}
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}

            <div className="pt-2 pb-2 border-t border-border flex items-end gap-2">
              <textarea
                className="field flex-1 resize-none py-2.5 max-h-28 min-h-[46px]"
                rows={1}
                placeholder="Напиши вопрос кочу..."
                value={input}
                onChange={(e) => setInput(e.target.value)}
                disabled={sending}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void send();
                  }
                }}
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
          </>
        )}
      </div>
    </div>
  );
}