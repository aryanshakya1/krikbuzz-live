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

  // Clear local Q&A turns when match cycle or authenticated user changes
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
      className="rounded-xl border border-[#1F2937] bg-[#111827] p-5 sm:p-6 space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[#1F2937]">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-[#10B981]" aria-hidden="true" />
          <div>
            <h2 id="ask-match-heading" className="text-base font-semibold text-[#F8FAFC]">
              Ask the Match
            </h2>
            <p className="text-xs text-[#94A3B8] mt-0.5">
              Gemini AI grounded strictly in verified match scorecards &amp; ball history
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] text-[#94A3B8]">
          <ShieldCheck className="h-3.5 w-3.5 text-[#10B981]" aria-hidden="true" />
          Cycle #{match.cycle} · As of {match.overs} ov
        </span>
      </div>

      {/* Suggested Questions */}
      <div className="space-y-2">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
          Suggested Questions
        </div>
        <div className="flex flex-wrap gap-2">
          {SUGGESTED_QUESTIONS.map((q) => (
            <button
              key={q}
              type="button"
              disabled={!user || isOffline || mutation.isPending}
              onClick={() => submitText(q)}
              className="px-3 py-1.5 rounded-lg text-xs font-medium bg-[#172033] hover:bg-[#1F2937] disabled:opacity-50 disabled:cursor-not-allowed text-[#E2E8F0] border border-[#1F2937] transition-colors cursor-pointer text-left"
            >
              {q}
            </button>
          ))}
        </div>
      </div>

      {/* Conversation / Answers */}
      <div className="space-y-3">
        {turns.length === 0 ? (
          <div className="rounded-lg border border-[#1F2937] bg-[#0D1420]/60 p-6 text-center space-y-2">
            <Bot className="h-6 w-6 text-[#64748B] mx-auto" aria-hidden="true" />
            <p className="text-xs text-[#94A3B8]">
              Ask about top scorers, wickets, chase math, recent overs, or player stats in the current match.
            </p>
          </div>
        ) : (
          <ul className="space-y-3">
            {turns.map((turn) => (
              <li
                key={turn.id}
                className="rounded-lg border border-[#1F2937] bg-[#172033] p-4 space-y-2.5 text-xs sm:text-sm"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="font-semibold text-[#F8FAFC]">Q: {turn.question}</div>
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
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium transition-colors cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-[#10B981] ${
                        tts.speakingId === turn.id
                          ? 'bg-[#10B981]/15 border-[#10B981] text-[#10B981]'
                          : 'bg-[#111827] border-[#1F2937] text-[#94A3B8] hover:text-[#F8FAFC] hover:border-[#374151]'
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
                <p className="text-[#E2E8F0] leading-relaxed whitespace-pre-wrap break-words">
                  {turn.response.answer}
                </p>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#1F2937]/70 text-[11px] text-[#94A3B8]">
                  <span className="tabular-nums">
                    As of Inn {turn.response.innings} · {turn.response.asOfOvers} ov (seq #
                    {turn.response.asOfSeq})
                  </span>
                  <div className="flex items-center gap-2 flex-wrap">
                    {turn.response.sources.map((src) => (
                      <span
                        key={src}
                        className="px-2 py-0.5 rounded bg-[#111827] border border-[#1F2937] text-[#94A3B8]"
                      >
                        {src}
                      </span>
                    ))}
                    <span className="px-2 py-0.5 rounded bg-[#10B981]/15 text-[#10B981] font-medium">
                      {formatModeLabel(turn.response)}
                    </span>
                    {turn.response.cached && (
                      <span className="px-2 py-0.5 rounded bg-[#111827] border border-[#1F2937] text-[#94A3B8]">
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
        <div className="rounded-lg border border-[#F59E0B]/30 bg-[#F59E0B]/10 p-3.5 text-xs text-[#FDE68A]">
          Ask the Match (including voice submission) is unavailable while offline.
        </div>
      ) : !user ? (
        <div className="rounded-lg border border-[#1F2937] bg-[#172033] p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="text-[#94A3B8]">Sign in to ask grounded questions about this match.</span>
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
              className="inline-flex items-center px-3 py-1.5 rounded-lg font-medium bg-[#111827] hover:bg-[#1F2937] text-[#F8FAFC] border border-[#1F2937] transition-colors"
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
              className="rounded-lg border border-[#F43F5E]/30 bg-[#F43F5E]/10 px-3 py-2 text-xs text-[#F8FAFC] flex items-center gap-2"
            >
              <AlertCircle className="h-3.5 w-3.5 text-[#F43F5E] shrink-0" aria-hidden="true" />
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
              className="flex-1 min-w-0 rounded-lg border border-[#1F2937] bg-[#0D1420] px-3 py-2 text-xs sm:text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none focus:border-[#10B981]"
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
              className={`inline-flex items-center justify-center rounded-lg border px-2.5 py-2 transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-[#10B981] ${
                !speech.isSupported || mutation.isPending || speech.status === 'processing'
                  ? 'bg-[#172033] border-[#1F2937] text-[#64748B] opacity-50 cursor-not-allowed'
                  : speech.isListening
                    ? 'bg-[#F43F5E]/15 border-[#F43F5E] text-[#F43F5E] hover:bg-[#F43F5E]/25 cursor-pointer'
                    : 'bg-[#172033] border-[#1F2937] text-[#E2E8F0] hover:border-[#10B981] hover:text-[#10B981] cursor-pointer'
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
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#10B981] hover:bg-[#059669] disabled:opacity-50 disabled:cursor-not-allowed px-3.5 py-2 text-xs sm:text-sm font-semibold text-[#090E17] transition-colors cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-[#10B981]"
            >
              {mutation.isPending ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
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

          {/* Voice Status & Accessibility Announcements */}
          <div role="status" aria-live="polite" className="space-y-1.5">
            {speech.status === 'listening' && (
              <div className="rounded-lg border border-[#10B981]/40 bg-[#10B981]/10 px-3 py-2 text-xs text-[#E2E8F0] flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="h-2 w-2 rounded-full bg-[#10B981] animate-pulse motion-reduce:animate-none shrink-0"
                    aria-hidden="true"
                  />
                  <span className="font-medium text-[#10B981]">Listening...</span>
                  {speech.interimTranscript && (
                    <span className="text-[#94A3B8] truncate italic">
                      &ldquo;{speech.interimTranscript}&rdquo;
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={speech.cancel}
                  className="text-[11px] font-medium text-[#94A3B8] hover:text-[#F8FAFC] underline cursor-pointer shrink-0"
                >
                  Cancel
                </button>
              </div>
            )}

            {speech.status === 'processing' && (
              <div className="text-xs text-[#94A3B8] flex items-center gap-1.5">
                <Loader2 className="h-3 w-3 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                <span>Processing speech...</span>
              </div>
            )}

            {speech.status === 'transcript_ready' && (
              <div className="text-xs text-[#10B981]">
                Transcript ready — review or edit above, then press Ask.
              </div>
            )}

            {(speech.status === 'permission_denied' ||
              speech.status === 'no_speech' ||
              speech.status === 'error') &&
              speech.errorMessage && (
                <div className="rounded-lg border border-[#F59E0B]/30 bg-[#F59E0B]/10 px-3 py-2 text-xs text-[#FCD34D]">
                  {speech.errorMessage}
                </div>
              )}

            {!speech.isSupported ? (
              <p className="text-[11px] text-[#64748B]">
                Voice input isn&apos;t supported in this browser — typed questions remain fully available.
              </p>
            ) : (
              <p className="text-[11px] text-[#64748B]">
                Voice input uses your browser&apos;s speech service; audio is never stored by Krikbuzz Live.
              </p>
            )}
          </div>
        </form>
      )}
    </section>
  );
}
