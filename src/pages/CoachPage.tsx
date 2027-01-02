import { Brain, Check, Copy, Send, Sparkles, Trash2 } from 'lucide-react';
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
  'Как мне добрать белок сегодня?',
  'Проанализируй мой вес за месяц',
  'Что съесть на ужин по моим нормам?',
  'Придумай тренировку на сегодня',
  'Какие упражнения мне стоит подтянуть?',
];

function sizeKb(parts: string[]): string {
  const bytes = new Blob(parts).size;
  return `${(bytes / 1024).toFixed(1)} КБ`;
}

function renderInline(text: string): ReactNode[] {
  // Ссылки [текст](https://...), жирный **текст**, курсив *текст*
  const pattern = /(\[[^\]]+\]\(https?:\/\/[^\s)]+\)|\*\*[^*]+\*\*|\*[^*\n]+\*)/g;
  return text.split(pattern).map((part, i) => {
    const linkMatch = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(part);
    if (linkMatch) {
      return (
        <a
          key={i}
          href={linkMatch[2]}
          target="_blank"
          rel="noopener noreferrer"
          className="text-accent underline underline-offset-2 break-all"
        >
          {linkMatch[1]}
        </a>
      );
    }
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={i}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return <em key={i}>{part.slice(1, -1)}</em>;
    }
    return <Fragment key={i}>{part}</Fragment>;
  });
}

function renderCoachText(text: string): ReactNode {
  const lines = text.split('\n');
  return lines.map((line, i) => {
    const headingMatch = /^#{1,3}\s+(.+)$/.exec(line.trim());
    const bulletMatch = /^[-*•]\s+(.+)$/.exec(line.trim());
    return (
      <Fragment key={i}>
        {i > 0 && <br />}
        {headingMatch ? (
          <strong className="font-bold">{renderInline(headingMatch[1])}</strong>
        ) : bulletMatch ? (
          <span>• {renderInline(bulletMatch[1])}</span>
        ) : (
          renderInline(line)
        )}
      </Fragment>
    );
  });
}

export function CoachPage() {
  const { user, showToast, dataVersion, refreshProfile } = useApp();
  const [copiedId, setCopiedId] = useState<string | null>(null);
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
      await refreshProfile();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не удалось получить ответ', 'error');
      await loadMessages();
    } finally {
      setSending(false);
      setStreamText('');
    }
  };

  const copyAnswer = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
      showToast('Ответ скопирован', 'ok');
    } catch {
      showToast('Не удалось скопировать текст', 'error');
    }
  };
  const clearChat = async () => {
    if (!navigator.onLine) {
      showToast('Для очистки чата нужен интернет', 'info');
      return;
    }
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
    <div
      className="max-w-lg mx-auto w-full px-4 pt-4 page-enter"
      style={{ height: 'calc(100dvh - 100px - env(safe-area-inset-bottom, 0px))' }}
    >
      <div className="flex flex-col h-full min-h-0">
        <header className="flex items-end justify-between gap-2 pb-3">
          <div className="min-w-0">
            <h1 className="text-[30px] font-bold leading-tight">Коч</h1>
            <p className="text-xs text-muted mt-0.5">Видит твои данные и меняет записи</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setPanelOpen((v) => !v)}
              className={`icon-btn ${panelOpen ? '!border-accent !text-accent' : ''}`}
              aria-label="Память и статистика"
            >
              <Brain className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => void clearChat()}
              disabled={sending || messages.length === 0}
              className="icon-btn"
              aria-label="Очистить чат"
            >
              <Trash2 className="w-5 h-5" />
            </button>
          </div>
        </header>

        <SyncBanner />

        {panelOpen ? (
          <div className="flex-1 overflow-y-auto py-3 space-y-3 -mx-1 px-1">
            <div className="card space-y-2.5">
              <h2 className="section-title">Статистика чата</h2>
              {[
                { label: 'Всего сообщений', value: messages.length },
                { label: 'Твоих', value: userCount },
                { label: 'Сообщений коча', value: assistantCount },
                { label: 'Объём текста', value: sizeKb(messages.map((m) => m.content)) },
                { label: 'Токенов всего', value: tokenSum },
                { label: 'Токенов в среднем на ответ', value: tokenAvg },
              ].map((row) => (
                <div key={row.label} className="flex justify-between gap-3 text-sm">
                  <span className="text-muted">{row.label}</span>
                  <span className="tabular-nums font-medium">{row.value}</span>
                </div>
              ))}
              <div className="flex justify-between gap-3 text-sm">
                <span className="text-muted">Первое сообщение</span>
                <span className="tabular-nums font-medium text-right">{firstDate}</span>
              </div>
            </div>

            <div className="card space-y-3">
              <div>
                <h2 className="section-title">Память</h2>
                <p className="text-xs text-muted mt-1 tabular-nums">
                  {memories.length} из 50 · {sizeKb(memories.map((m) => m.content))}
                </p>
              </div>
              {memories.length === 0 ? (
                <p className="text-sm text-muted leading-relaxed">
                  Коч пока ничего о тебе не запомнил. Он сам запоминает важное из разговоров — цели,
                  травмы, любимые продукты, распорядок.
                </p>
              ) : (
                <ul className="space-y-2">
                  {memories.map((m) => (
                    <li
                      key={m.id}
                      className="flex items-start gap-1 bg-surface-2 border border-border rounded-2xl pl-3.5 pr-0.5 py-0.5"
                    >
                      <span className="flex-1 text-sm break-words py-2.5 leading-snug">{m.content}</span>
                      <button
                        type="button"
                        onClick={() => void removeFact(m.id)}
                        className="shrink-0 w-11 h-11 rounded-xl flex items-center justify-center text-muted"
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
                  className="field flex-1 min-w-0"
                  maxLength={300}
                  placeholder="Новый факт..."
                  value={newFact}
                  onChange={(e) => setNewFact(e.target.value)}
                />
                <button
                  type="button"
                  className="btn-primary shrink-0 px-4"
                  disabled={savingFact || !newFact.trim()}
                  onClick={() => void submitFact()}
                >
                  Добавить
                </button>
              </div>
            </div>

            <button
              type="button"
              className="btn-secondary w-full"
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
                    <div className="skeleton h-11 w-2/5" />
                  </div>
                  <div className="flex justify-start">
                    <div className="skeleton h-28 w-4/5" />
                  </div>
                  <div className="flex justify-end">
                    <div className="skeleton h-11 w-1/3" />
                  </div>
                </div>
              ) : messages.length === 0 ? (
                <div className="pt-6 flex flex-col items-center text-center gap-5">
                  <span className="w-14 h-14 rounded-[20px] bg-accent-soft text-accent flex items-center justify-center">
                    <Sparkles className="w-7 h-7" strokeWidth={2} />
                  </span>
                  <div className="space-y-1.5">
                    <h2 className="text-xl font-bold">Спроси коча</h2>
                    <p className="text-sm text-muted leading-relaxed max-w-[300px]">
                      Я твой ИИ-тренер. Могу разобрать тренировки, питание и вес, записать еду, вес
                      или тренировку, поменять расписание и найти что-то в интернете.
                    </p>
                  </div>
                  <div className="w-full space-y-2 pt-1 text-left">
                    {SUGGESTIONS.map((s) => (
                      <button
                        key={s}
                        type="button"
                        className="w-full text-left bg-surface-2 border border-border rounded-2xl px-4 py-3 min-h-[48px] text-sm leading-snug hover:border-border-strong transition-colors"
                        onClick={() => void send(s)}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((m) => (
                  <div
                    key={m.id}
                    className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[86%] rounded-[20px] px-4 py-2.5 text-[15px] leading-[1.5] whitespace-pre-wrap break-words ${
                        m.role === 'user'
                          ? 'bg-accent text-accent-fg rounded-br-[6px] font-medium'
                          : 'bg-surface border border-border text-text rounded-bl-[6px]'
                      }`}
                    >
                      {renderCoachText(m.content)}
                      {m.role === 'assistant' && (
                        <div className="mt-1.5 -mb-1 flex justify-end">
                          <button
                            type="button"
                            onClick={() => void copyAnswer(m.id, m.content)}
                            className="inline-flex items-center gap-1 min-h-[32px] px-2 -mr-2 rounded-lg text-[11px] text-muted hover:text-text"
                            aria-label="Скопировать ответ"
                          >
                            {copiedId === m.id ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-ok" /> Скопировано
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" /> Копировать
                              </>
                            )}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}
              {sending && (
                <div className="flex justify-start">
                  <div className="max-w-[86%] rounded-[20px] rounded-bl-[6px] px-4 py-2.5 text-[15px] leading-[1.5] bg-surface border border-border text-text whitespace-pre-wrap break-words">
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
                    className="chip text-text-soft"
                    onClick={() => void send(s)}
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}

            <div className="pt-1 pb-1">
              <div
                className="flex items-end gap-1.5 rounded-[26px] border border-border-strong p-1.5 pl-4"
                style={{
                  backgroundColor: 'var(--surface)',
                  boxShadow: 'var(--shadow-card)',
                }}
              >
                <textarea
                  className="flex-1 min-w-0 resize-none bg-transparent border-0 outline-none py-2.5 max-h-28 min-h-[44px] text-base leading-snug placeholder:text-faint"
                  rows={1}
                  placeholder="Напиши вопрос кочу..."
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  disabled={sending}
                  aria-label="Сообщение кочу"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      void send();
                    }
                  }}
                />
                <button
                  type="button"
                  className="fab shrink-0 w-11 h-11 rounded-full flex items-center justify-center disabled:opacity-40"
                  disabled={sending || !input.trim()}
                  onClick={() => void send()}
                  aria-label="Отправить"
                >
                  <Send className="w-[18px] h-[18px]" strokeWidth={2.2} />
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
