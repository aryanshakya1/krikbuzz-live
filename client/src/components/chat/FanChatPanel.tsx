import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowDown,
  Loader2,
  Lock,
  LogIn,
  MessageSquare,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import type { ConnectionStatus } from '../../hooks/useMatchStream';
import { fetchChatHistory, sendChatMessage } from '../../services/api';
import type { ChatMessageData } from '../../types/api';

const MAX_CHAT_CHARS = 280;
const MAX_CLIENT_MESSAGES = 150;

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'F';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase();
}

function formatMessageTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function FanChatPanel({
  matchId,
  connectionStatus,
}: {
  matchId: string;
  connectionStatus: ConnectionStatus;
}) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState('');
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [olderMessages, setOlderMessages] = useState<ChatMessageData[]>([]);
  const [olderCursor, setOlderCursor] = useState<string | null>(null);
  const [olderHasMore, setOlderHasMore] = useState<boolean | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [sentLocal, setSentLocal] = useState<ChatMessageData[]>([]);
  const [showNewIndicator, setShowNewIndicator] = useState(false);

  const listRef = useRef<HTMLDivElement | null>(null);
  const isNearBottomRef = useRef(true);

  const historyQuery = useQuery({
    queryKey: ['chat-history', matchId],
    queryFn: () => fetchChatHistory(matchId, { limit: 30 }),
  });

  const liveQuery = useQuery<ChatMessageData[]>({
    queryKey: ['chat-live', matchId],
    queryFn: () => [],
    initialData: [],
    staleTime: Infinity,
  });

  const mutation = useMutation({
    mutationFn: (text: string) => sendChatMessage(matchId, text),
    onSuccess: (res) => {
      setSubmitError(null);
      setDraft('');
      setSentLocal((prev) => {
        if (prev.some((m) => m.id === res.message.id)) return prev;
        return [...prev, res.message];
      });
      queryClient.setQueryData<ChatMessageData[]>(['chat-live', matchId], (prev = []) => {
        if (prev.some((m) => m.id === res.message.id)) return prev;
        const next = [...prev, res.message];
        return next.length > 100 ? next.slice(next.length - 100) : next;
      });
    },
    onError: (err) => {
      setSubmitError(err instanceof Error ? err.message : 'Unable to send message');
    },
  });

  // Reset local state when match changes
  useEffect(() => {
    setOlderMessages([]);
    setOlderCursor(null);
    setOlderHasMore(null);
    setSentLocal([]);
    setSubmitError(null);
  }, [matchId]);

  const messages = useMemo(() => {
    const byId = new Map<string, ChatMessageData>();
    for (const msg of olderMessages) byId.set(msg.id, msg);
    for (const msg of historyQuery.data?.messages ?? []) byId.set(msg.id, msg);
    for (const msg of liveQuery.data ?? []) byId.set(msg.id, msg);
    for (const msg of sentLocal) byId.set(msg.id, msg);

    const sorted = Array.from(byId.values()).sort((a, b) => {
      const cmp = a.createdAt.localeCompare(b.createdAt);
      return cmp !== 0 ? cmp : a.id.localeCompare(b.id);
    });
    return sorted.length > MAX_CLIENT_MESSAGES
      ? sorted.slice(sorted.length - MAX_CLIENT_MESSAGES)
      : sorted;
  }, [olderMessages, historyQuery.data?.messages, liveQuery.data, sentLocal]);

  const canLoadMore = olderHasMore ?? historyQuery.data?.hasMore ?? false;
  const activeCursor = olderHasMore !== null ? olderCursor : (historyQuery.data?.nextCursor ?? null);

  useEffect(() => {
    const container = listRef.current;
    if (!container) return;
    if (isNearBottomRef.current) {
      container.scrollTop = container.scrollHeight;
      setShowNewIndicator(false);
    } else if (messages.length > 0) {
      setShowNewIndicator(true);
    }
  }, [messages.length]);

  function handleScroll() {
    const container = listRef.current;
    if (!container) return;
    const distanceFromBottom =
      container.scrollHeight - container.scrollTop - container.clientHeight;
    const nearBottom = distanceFromBottom < 48;
    isNearBottomRef.current = nearBottom;
    if (nearBottom) {
      setShowNewIndicator(false);
    }
  }

  async function handleLoadOlder() {
    if (!activeCursor || loadingOlder) return;
    const container = listRef.current;
    const prevScrollHeight = container?.scrollHeight ?? 0;
    const prevScrollTop = container?.scrollTop ?? 0;

    setLoadingOlder(true);
    try {
      const page = await fetchChatHistory(matchId, { before: activeCursor, limit: 30 });
      setOlderMessages((prev) => [...page.messages, ...prev]);
      setOlderCursor(page.nextCursor);
      setOlderHasMore(page.hasMore);

      requestAnimationFrame(() => {
        if (container) {
          const newScrollHeight = container.scrollHeight;
          container.scrollTop = prevScrollTop + (newScrollHeight - prevScrollHeight);
        }
      });
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to load older messages');
    } finally {
      setLoadingOlder(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mutation.isPending) return;
    const trimmed = draft.trim();
    if (!trimmed) {
      setSubmitError('Message cannot be empty');
      return;
    }
    setSubmitError(null);
    mutation.mutate(trimmed);
  }

  const charCount = [...draft].length;
  const isOverLimit = charCount > MAX_CHAT_CHARS;
  const isFan = user?.role === 'fan';

  return (
    <section
      aria-labelledby="fan-chat-heading"
      className="rounded-xl border border-[#1F2937] bg-[#111827] flex flex-col overflow-hidden"
    >
      {/* Header */}
      <div className="px-4 sm:px-5 py-3.5 border-b border-[#1F2937] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-[#10B981]" aria-hidden="true" />
          <h2
            id="fan-chat-heading"
            className="text-sm font-semibold uppercase tracking-wider text-[#F8FAFC]"
          >
            Fan Chat
          </h2>
        </div>
        <div className="flex items-center gap-3 text-[11px]">
          <span className="inline-flex items-center gap-1 text-[#94A3B8]">
            <ShieldCheck className="h-3.5 w-3.5 text-[#10B981]" aria-hidden="true" />
            AI moderated
          </span>
          <span
            className={`inline-flex items-center gap-1.5 font-medium ${
              connectionStatus === 'live' ? 'text-[#10B981]' : 'text-[#F59E0B]'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                connectionStatus === 'live'
                  ? 'bg-[#10B981]'
                  : connectionStatus === 'offline'
                    ? 'bg-[#F43F5E]'
                    : 'bg-[#F59E0B]'
              }`}
              aria-hidden="true"
            />
            {connectionStatus === 'live'
              ? 'Live'
              : connectionStatus === 'offline'
                ? 'Offline'
                : 'Syncing'}
          </span>
        </div>
      </div>

      {/* Scrollable Message List */}
      <div className="relative">
        <div
          ref={listRef}
          onScroll={handleScroll}
          role="log"
          aria-live="polite"
          aria-label="Live fan chat messages"
          className="h-80 sm:h-96 overflow-y-auto px-4 sm:px-5 py-4 space-y-3"
        >
          {canLoadMore && activeCursor && (
            <div className="flex justify-center pb-1">
              <button
                type="button"
                onClick={() => void handleLoadOlder()}
                disabled={loadingOlder}
                className="px-3 py-1 rounded-lg text-xs font-medium bg-[#172033] hover:bg-[#1F2937] text-[#94A3B8] hover:text-[#F8FAFC] border border-[#1F2937] transition-colors cursor-pointer disabled:opacity-50"
              >
                {loadingOlder ? 'Loading older messages...' : 'Load older messages'}
              </button>
            </div>
          )}

          {historyQuery.isLoading ? (
            <div className="space-y-3 animate-pulse">
              <div className="h-12 bg-[#172033] rounded-lg" />
              <div className="h-12 bg-[#172033] rounded-lg" />
              <div className="h-12 bg-[#172033] rounded-lg" />
            </div>
          ) : historyQuery.isError ? (
            <div
              role="alert"
              className="rounded-lg border border-[#F43F5E]/30 bg-[#F43F5E]/10 p-3 text-xs text-[#F8FAFC] flex items-center gap-2"
            >
              <AlertCircle className="h-4 w-4 text-[#F43F5E] shrink-0" aria-hidden="true" />
              <span>Unable to load chat history.</span>
            </div>
          ) : messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-8 space-y-2">
              <MessageSquare className="h-6 w-6 text-[#64748B]" aria-hidden="true" />
              <p className="text-xs text-[#94A3B8]">
                No messages yet. Start the match conversation!
              </p>
            </div>
          ) : (
            messages.map((msg) => {
              const isOwn = user?.id === msg.userId;
              return (
                <div
                  key={msg.id}
                  className={`flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-xs ${
                    isOwn
                      ? 'bg-[#10B981]/10 border-[#10B981]/30'
                      : 'bg-[#172033] border-[#1F2937]'
                  }`}
                >
                  <div
                    aria-hidden="true"
                    className="h-7 w-7 rounded-full bg-[#111827] border border-[#1F2937] flex items-center justify-center text-[10px] font-bold text-[#10B981] shrink-0"
                  >
                    {getInitials(msg.displayName)}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#F8FAFC] truncate">
                        {msg.displayName}
                        {isOwn ? ' (You)' : ''}
                      </span>
                      <time
                        dateTime={msg.createdAt}
                        className="text-[10px] text-[#64748B] tabular-nums shrink-0"
                      >
                        {formatMessageTime(msg.createdAt)}
                      </time>
                    </div>
                    <p className="text-[#E2E8F0] break-words whitespace-pre-wrap leading-relaxed">
                      {msg.text}
                    </p>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {showNewIndicator && (
          <button
            type="button"
            onClick={() => {
              if (listRef.current) {
                listRef.current.scrollTop = listRef.current.scrollHeight;
              }
              isNearBottomRef.current = true;
              setShowNewIndicator(false);
            }}
            className="absolute bottom-3 right-4 inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-semibold bg-[#10B981] text-[#090E17] shadow-lg cursor-pointer"
          >
            <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
            New messages
          </button>
        )}
      </div>

      {/* Composer */}
      <div className="p-4 sm:px-5 border-t border-[#1F2937] bg-[#0F1624] space-y-2.5">
        {connectionStatus === 'offline' ? (
          <div className="flex items-center gap-2 text-xs text-[#FDE68A]">
            <Lock className="h-4 w-4 text-[#F59E0B] shrink-0" aria-hidden="true" />
            <span>Fan chat submission is unavailable while offline.</span>
          </div>
        ) : !user ? (
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <span className="text-[#94A3B8]">Sign in as a fan to join live match chat.</span>
            <div className="flex items-center gap-2">
              <Link
                to="/login"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold bg-[#10B981] hover:bg-[#059669] text-[#090E17] transition-colors"
              >
                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                Login
              </Link>
              <Link
                to="/signup"
                className="inline-flex items-center px-3 py-1.5 rounded-lg font-medium bg-[#172033] hover:bg-[#1F2937] text-[#F8FAFC] border border-[#1F2937] transition-colors"
              >
                Signup
              </Link>
            </div>
          </div>
        ) : !isFan ? (
          <div className="flex items-center gap-2 text-xs text-[#94A3B8]">
            <Lock className="h-4 w-4 text-[#F59E0B] shrink-0" aria-hidden="true" />
            <span>Chat posting is restricted to fan accounts.</span>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-2">
            {submitError && (
              <div
                role="alert"
                className="rounded-lg border border-[#F43F5E]/30 bg-[#F43F5E]/10 px-3 py-2 text-xs text-[#F8FAFC] flex items-center gap-2"
              >
                <AlertCircle className="h-3.5 w-3.5 text-[#F43F5E] shrink-0" aria-hidden="true" />
                <span>{submitError}</span>
              </div>
            )}

            <div className="flex items-center gap-2">
              <label htmlFor="fan-chat-input" className="sr-only">
                Send a fan chat message
              </label>
              <input
                id="fan-chat-input"
                type="text"
                value={draft}
                onChange={(e) => {
                  setDraft(e.target.value);
                  if (submitError) setSubmitError(null);
                }}
                placeholder="Share your match reaction..."
                disabled={mutation.isPending}
                maxLength={320}
                className="flex-1 min-w-0 rounded-lg border border-[#1F2937] bg-[#111827] px-3 py-2 text-xs sm:text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none focus:border-[#10B981]"
              />
              <button
                type="submit"
                disabled={mutation.isPending || isOverLimit || draft.trim().length === 0}
                aria-label={mutation.isPending ? 'Checking message' : 'Send message'}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#10B981] hover:bg-[#059669] disabled:opacity-50 disabled:cursor-not-allowed px-3.5 py-2 text-xs sm:text-sm font-semibold text-[#090E17] transition-colors cursor-pointer shrink-0"
              >
                {mutation.isPending ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    Checking...
                  </>
                ) : (
                  <>
                    <Send className="h-3.5 w-3.5" aria-hidden="true" />
                    Send
                  </>
                )}
              </button>
            </div>

            <div className="flex items-center justify-between text-[11px] text-[#64748B]">
              <span>Messages are checked by AI moderation before posting.</span>
              <span className={`tabular-nums ${isOverLimit ? 'text-[#F43F5E]' : ''}`}>
                {charCount}/{MAX_CHAT_CHARS}
              </span>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}
