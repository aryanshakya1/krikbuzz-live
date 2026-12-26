import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import {
  AlertCircle,
  Bot,
  Loader2,
  LogIn,
  Mic,
  MicOff,
  Send,
  ShieldCheck,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useIsOffline } from '../../hooks/useIsOffline';
import { useSpeechRecognition } from '../../hooks/useSpeechRecognition';
import { useSpeechSynthesis } from '../../hooks/useSpeechSynthesis';
import { askMatchQuestion } from '../../services/api';
import type { AskMatchResponse, MatchData } from '../../types/api';

const SUGGESTED_QUESTIONS = [
  'Who has scored the most runs?',
  'Who has taken the most wickets?',
  'What is the current chase situation?',
  'What happened in the last over?',
  'Compare both innings',
];

const MAX_LOCAL_QA_ITEMS = 10;

interface QaTurn {
  id: string;
  question: string;
  response: AskMatchResponse;
}

function formatModeLabel(res: AskMatchResponse): string {
  switch (res.answerMode) {
    case 'gemini_grounded':
      return 'Gemini Grounded';
    case 'deterministic_fallback':
      return 'Grounded Fallback';
    case 'safe_refusal':
      return 'Safe Refusal';
    default:
      return 'Grounded';
  }
}

export function AskMatchPanel({ match }: { match: MatchData }) {
  const { user } = useAuth();
  const isOffline = useIsOffline();
  const [question, setQuestion] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [turns, setTurns] = useState<QaTurn[]>([]);
  const activeContextRef = useRef({
    cycle: match.cycle,
    matchId: match.matchId,
    userId: user?.id,
  });

  const voiceContextKey = `${match.matchId}:${match.cycle}:${user?.id ?? 'anon'}`;

  const speech = useSpeechRecognition({
    lang: 'en-IN',
    maxDurationMs: 15_000,
    maxTranscriptLength: 500,
    contextKey: voiceContextKey,
    onFinalTranscript: (transcript) => {
      setQuestion(transcript.slice(0, 500));
      setErrorMsg(null);
    },
  });

  const tts = useSpeechSynthesis({
    preferredLang: 'en-IN',
    contextKey: voiceContextKey,
  });

  useEffect(() => {
    activeContextRef.current = {
      cycle: match.cycle,
      matchId: match.matchId,
      userId: user?.id,
    };
    setTurns([]);
    setErrorMsg(null);
  }, [match.cycle, match.matchId, user?.id]);

  const mutation = useMutation({
    mutationFn: (vars: { question: string; cycle: number; matchId: string; userId?: string }) =>
      askMatchQuestion(vars.matchId, vars.question),
    onSuccess: (res, vars) => {
      const current = activeContextRef.current;
      if (
        vars.cycle !== current.cycle ||
        vars.matchId !== current.matchId ||
        vars.userId !== current.userId ||
        res.cycle !== current.cycle
      ) {
        return;
      }
      setErrorMsg(null);
      setQuestion('');
      setTurns((prev) => {
        const next = [
          ...prev,
          { id: `${Date.now()}-${prev.length}`, question: vars.question, response: res },
        ];
        return next.length > MAX_LOCAL_QA_ITEMS
          ? next.slice(next.length - MAX_LOCAL_QA_ITEMS)
          : next;
      });
    },
    onError: (err, vars) => {
      const current = activeContextRef.current;
      if (
        vars.cycle !== current.cycle ||
        vars.matchId !== current.matchId ||
        vars.userId !== current.userId
      ) {
        return;
      }
      setErrorMsg(err instanceof Error ? err.message : 'Unable to answer question');
    },
  });

  function submitText(text: string) {
    if (isOffline || mutation.isPending) return;
    const trimmed = text.trim();
    if (!trimmed) {
      setErrorMsg('Please enter a cricket question.');
      return;
    }
    if (speech.isListening) {
      speech.cancel();
    } else {
      speech.resetStatus();
    }
    setErrorMsg(null);
    mutation.mutate({
      question: trimmed,
      cycle: match.cycle,
      matchId: match.matchId,
      userId: user?.id,
    });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    submitText(question);
  }

  return (
    <section
      aria-labelledby="ask-match-heading"
      className="kb-card rounded-2xl border border-kb-border bg-kb-surface p-4 sm:p-6 space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-kb-border">
        <div className="flex items-center gap-2.5">
          <div className="h-8 w-8 rounded-lg bg-kb-primary-soft border border-kb-primary/35 flex items-center justify-center shrink-0">
            <Sparkles className="h-4 w-4 text-kb-primary" aria-hidden="true" />
          </div>
          <div>
            <h2 id="ask-match-heading" className="text-base font-semibold text-kb-text">
              Ask the Match
            </h2>
            <p className="text-xs text-kb-muted mt-0.5">
              Gemini AI grounded strictly in verified match scorecards &amp; ball history
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] text-kb-muted tabular-nums">
          <ShieldCheck className="h-3.5 w-3.5 text-kb-primary" aria-hidden="true" />
          Cycle #{match.cycle} · As of {match.overs} ov
        </span>
      </div>

      {/* Suggested Questions */}
      <div className="space-y-2">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-kb-muted">
          Suggested Questions
        </div>
        <div className="flex flex-wrap gap-2">
          {SUGGESTED_QUESTIONS.map((q) => (
            <button
              key={q}
              type="button"
              disabled={!user || isOffline || mutation.isPending}
              onClick={() => submitText(q)}
              className="px-3 py-1.5 rounded-xl text-xs font-medium bg-kb-elevated hover:border-kb-primary/60 disabled:opacity-50 disabled:cursor-not-allowed text-kb-body border border-kb-border transition-colors cursor-pointer text-left focus-visible:outline-2 focus-visible:outline-kb-primary"
            >
              {q}
            </button>
          ))}
        </div>
      </div>

      {/* Conversation / Answers */}
      <div className="space-y-3">
        {turns.length === 0 ? (
          <div className="rounded-xl border border-kb-border bg-kb-bg/50 p-6 text-center space-y-2">
            <Bot className="h-6 w-6 text-kb-subtle mx-auto" aria-hidden="true" />
            <p className="text-xs text-kb-muted">
              Ask about top scorers, wickets, chase math, recent overs, or player stats in the current match.
            </p>
          </div>
        ) : (
          <ul className="space-y-3">
            {turns.map((turn) => (
              <li
                key={turn.id}
                className="rounded-xl border border-kb-border bg-kb-elevated p-4 space-y-2.5 text-xs sm:text-sm"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="font-semibold text-kb-text">Q: {turn.question}</div>
                  {tts.isSupported && (
                    <button
                      type="button"
                      onClick={() => {
                        if (tts.speakingId === turn.id) {
                          tts.stop();
                        } else {
                          tts.speak(turn.id, turn.response.answer);
                        }
                      }}
                      aria-label={
                        tts.speakingId === turn.id ? 'Stop reading answer' : 'Read answer aloud'
                      }
                      aria-pressed={tts.speakingId === turn.id}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium transition-colors cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-kb-primary ${
                        tts.speakingId === turn.id
                          ? 'bg-kb-primary-soft border-kb-primary text-kb-primary'
                          : 'bg-kb-surface border-kb-border text-kb-muted hover:text-kb-text hover:border-kb-strong'
                      }`}
                    >
                      {tts.speakingId === turn.id ? (
                        <>
                          <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                          <span className="hidden sm:inline">Stop</span>
                        </>
                      ) : (
                        <>
                          <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span className="hidden sm:inline">Listen</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
                <p className="text-kb-body leading-relaxed whitespace-pre-wrap break-words">
                  {turn.response.answer}
                </p>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-kb-border text-[11px] text-kb-muted">
                  <span className="tabular-nums">
                    As of Inn {turn.response.innings} · {turn.response.asOfOvers} ov (seq #
                    {turn.response.asOfSeq})
                  </span>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {turn.response.sources.map((src) => (
                      <span
                        key={src}
                        className="px-2 py-0.5 rounded bg-kb-surface border border-kb-border text-kb-muted"
                      >
                        {src}
                      </span>
                    ))}
                    <span className="px-2 py-0.5 rounded bg-kb-primary-soft text-kb-primary font-medium">
                      {formatModeLabel(turn.response)}
                    </span>
                    {turn.response.cached && (
                      <span className="px-2 py-0.5 rounded bg-kb-surface border border-kb-border text-kb-muted">
                        Cached
                      </span>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Input / Auth */}
      {isOffline ? (
        <div className="rounded-xl border border-kb-warning/35 bg-kb-warning-soft p-3.5 text-xs text-kb-warning-text">
          Ask the Match (including voice submission) is unavailable while offline.
        </div>
      ) : !user ? (
        <div className="rounded-xl border border-kb-border bg-kb-elevated p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="text-kb-muted">Sign in to ask grounded questions about this match.</span>
          <div className="flex items-center gap-2">
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold bg-kb-primary hover:bg-kb-primary-hover text-kb-on-primary transition-colors"
            >
              <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
              Login
            </Link>
            <Link
              to="/signup"
              className="inline-flex items-center px-3 py-1.5 rounded-lg font-medium bg-kb-surface hover:border-kb-strong text-kb-text border border-kb-border transition-colors"
            >
              Signup
            </Link>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-2">
          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl border border-kb-danger/35 bg-kb-danger-soft px-3 py-2 text-xs text-kb-text flex items-center gap-2"
            >
              <AlertCircle className="h-3.5 w-3.5 text-kb-danger shrink-0" aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="flex items-center gap-2">
            <label htmlFor="ask-match-input" className="sr-only">
              Ask a question about the match
            </label>
            <input
              id="ask-match-input"
              type="text"
              value={question}
              onChange={(e) => {
                setQuestion(e.target.value);
                if (errorMsg) setErrorMsg(null);
              }}
              placeholder="Ask about scores, players, overs, or chase..."
              disabled={mutation.isPending}
              maxLength={500}
              className="flex-1 min-w-0 rounded-xl border border-kb-border bg-kb-bg px-3.5 py-2 text-xs sm:text-sm text-kb-text placeholder:text-kb-subtle focus:outline-none focus:border-kb-primary"
            />
            <button
              type="button"
              onClick={() => {
                if (speech.isListening) {
                  speech.stop();
                } else {
                  setErrorMsg(null);
                  speech.start();
                }
              }}
              disabled={!speech.isSupported || mutation.isPending || speech.status === 'processing'}
              aria-pressed={speech.isListening}
              aria-label={
                !speech.isSupported
                  ? 'Voice input unavailable in this browser'
                  : speech.isListening
                    ? 'Stop voice input'
                    : 'Start voice input'
              }
              title={
                !speech.isSupported
                  ? 'Voice input unavailable in this browser'
                  : speech.isListening
                    ? 'Stop listening'
                    : 'Ask with voice'
              }
              className={`inline-flex items-center justify-center rounded-xl border px-2.5 py-2 transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-kb-primary ${
                !speech.isSupported || mutation.isPending || speech.status === 'processing'
                  ? 'bg-kb-elevated border-kb-border text-kb-subtle opacity-50 cursor-not-allowed'
                  : speech.isListening
                    ? 'bg-kb-danger-soft border-kb-danger text-kb-danger cursor-pointer'
                    : 'bg-kb-elevated border-kb-border text-kb-body hover:border-kb-primary hover:text-kb-primary cursor-pointer'
              }`}
            >
              {speech.isListening ? (
                <MicOff className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Mic className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
            <button
              type="submit"
              disabled={mutation.isPending || question.trim().length === 0}
              aria-label={mutation.isPending ? 'Analyzing match data' : 'Ask question'}
              className="inline-flex items-center gap-1.5 rounded-xl bg-kb-primary hover:bg-kb-primary-hover disabled:opacity-50 disabled:cursor-not-allowed px-3.5 py-2 text-xs sm:text-sm font-semibold text-kb-on-primary transition-colors cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-kb-primary"
            >
              {mutation.isPending ? (
                <>
                  <Loader2
                    className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none"
                    aria-hidden="true"
                  />
                  Thinking...
                </>
              ) : (
                <>
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  Ask
                </>
              )}
            </button>
          </div>

          <div role="status" aria-live="polite" className="space-y-1.5">
            {speech.status === 'listening' && (
              <div className="rounded-xl border border-kb-primary/40 bg-kb-primary-soft px-3 py-2 text-xs text-kb-body flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="h-2 w-2 rounded-full bg-kb-primary animate-pulse motion-reduce:animate-none shrink-0"
                    aria-hidden="true"
                  />
                  <span className="font-medium text-kb-primary">Listening...</span>
                  {speech.interimTranscript && (
                    <span className="text-kb-muted truncate italic">
                      &ldquo;{speech.interimTranscript}&rdquo;
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={speech.cancel}
                  className="text-[11px] font-medium text-kb-muted hover:text-kb-text underline cursor-pointer shrink-0"
                >
                  Cancel
                </button>
              </div>
            )}

            {speech.status === 'processing' && (
              <div className="text-xs text-kb-muted flex items-center gap-1.5">
                <Loader2
                  className="h-3 w-3 animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
                <span>Processing speech...</span>
              </div>
            )}

            {speech.status === 'transcript_ready' && (
              <div className="text-xs text-kb-primary">
                Transcript ready — review or edit above, then press Ask.
              </div>
            )}

            {(speech.status === 'permission_denied' ||
              speech.status === 'no_speech' ||
              speech.status === 'error') &&
              speech.errorMessage && (
                <div className="rounded-xl border border-kb-warning/35 bg-kb-warning-soft px-3 py-2 text-xs text-kb-warning-text">
                  {speech.errorMessage}
                </div>
              )}

            {!speech.isSupported ? (
              <p className="text-[11px] text-kb-subtle">
                Voice input isn&apos;t supported in this browser — typed questions remain fully available.
              </p>
            ) : (
              <p className="text-[11px] text-kb-subtle">
                Voice input uses your browser&apos;s speech service; audio is never stored by Krikbuzz Live.
              </p>
            )}
          </div>
        </form>
      )}
    </section>
  );
}
