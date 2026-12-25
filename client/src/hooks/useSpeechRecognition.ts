import { useCallback, useEffect, useRef, useState } from 'react';

export interface SpeechRecognitionAlternativeLike {
  readonly transcript: string;
  readonly confidence: number;
}

export interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

export interface SpeechRecognitionResultListLike {
  readonly length: number;
  [index: number]: SpeechRecognitionResultLike;
}

export interface SpeechRecognitionEventLike {
  readonly resultIndex: number;
  readonly results: SpeechRecognitionResultListLike;
}

export interface SpeechRecognitionErrorEventLike {
  readonly error: string;
  readonly message?: string;
}

export interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

export type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

declare global {
  interface Window {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  }
}

export type SpeechRecognitionStatus =
  | 'idle'
  | 'listening'
  | 'processing'
  | 'transcript_ready'
  | 'permission_denied'
  | 'no_speech'
  | 'unavailable'
  | 'error';

export interface UseSpeechRecognitionOptions {
  lang?: string;
  maxDurationMs?: number;
  maxTranscriptLength?: number;
  contextKey?: string;
  onFinalTranscript?: (transcript: string) => void;
}

export interface UseSpeechRecognitionResult {
  isSupported: boolean;
  status: SpeechRecognitionStatus;
  isListening: boolean;
  interimTranscript: string;
  finalTranscript: string;
  errorMessage: string | null;
  start: () => void;
  stop: () => void;
  cancel: () => void;
  resetStatus: () => void;
}

export function getSpeechRecognitionConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') {
    return null;
  }
  return window.SpeechRecognition ?? window.webkitSpeechRecognition ?? null;
}

const DEFAULT_MAX_DURATION_MS = 15_000;
const DEFAULT_MAX_TRANSCRIPT_LENGTH = 500;

export function useSpeechRecognition(
  options: UseSpeechRecognitionOptions = {},
): UseSpeechRecognitionResult {
  const {
    lang = 'en-IN',
    maxDurationMs = DEFAULT_MAX_DURATION_MS,
    maxTranscriptLength = DEFAULT_MAX_TRANSCRIPT_LENGTH,
    contextKey,
    onFinalTranscript,
  } = options;

  const ctor = getSpeechRecognitionConstructor();
  const isSupported = ctor !== null;

  const [status, setStatus] = useState<SpeechRecognitionStatus>(() =>
    isSupported ? 'idle' : 'unavailable',
  );
  const [interimTranscript, setInterimTranscript] = useState('');
  const [finalTranscript, setFinalTranscript] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const sessionIdRef = useRef(0);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const timeoutRef = useRef<number | null>(null);
  const activeRef = useRef(false);
  const hadTerminalOutcomeRef = useRef(false);
  const finalBufferRef = useRef('');
  const onFinalTranscriptRef = useRef(onFinalTranscript);

  useEffect(() => {
    onFinalTranscriptRef.current = onFinalTranscript;
  }, [onFinalTranscript]);

  const clearTimer = useCallback(() => {
    if (timeoutRef.current !== null) {
      window.clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
  }, []);

  const cleanupInstance = useCallback(
    (mode: 'stop' | 'abort') => {
      clearTimer();
      const instance = recognitionRef.current;
      recognitionRef.current = null;
      activeRef.current = false;
      if (!instance) return;
      instance.onstart = null;
      instance.onresult = null;
      instance.onerror = null;
      instance.onend = null;
      try {
        if (mode === 'abort') {
          instance.abort();
        } else {
          instance.stop();
        }
      } catch {
        // Ignore already-stopped instance errors across browser engines.
      }
    },
    [clearTimer],
  );

  // Clean up on unmount and handle React StrictMode cleanly.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      sessionIdRef.current += 1;
      cleanupInstance('abort');
    };
  }, [cleanupInstance]);

  // Stop active recognition when user logs out or match/cycle context changes.
  useEffect(() => {
    if (contextKey === undefined) return;
    sessionIdRef.current += 1;
    cleanupInstance('abort');
    finalBufferRef.current = '';
    setInterimTranscript('');
    setFinalTranscript('');
    setErrorMessage(null);
    setStatus(getSpeechRecognitionConstructor() ? 'idle' : 'unavailable');
  }, [contextKey, cleanupInstance]);

  const cancel = useCallback(() => {
    sessionIdRef.current += 1;
    cleanupInstance('abort');
    finalBufferRef.current = '';
    if (!mountedRef.current) return;
    setInterimTranscript('');
    setErrorMessage(null);
    setStatus(getSpeechRecognitionConstructor() ? 'idle' : 'unavailable');
  }, [cleanupInstance]);

  const stop = useCallback(() => {
    if (!activeRef.current) return;
    clearTimer();
    const instance = recognitionRef.current;
    if (!instance) return;
    if (mountedRef.current) {
      setStatus('processing');
    }
    try {
      instance.stop();
    } catch {
      // If stop throws, fall back to clean cancellation.
      cancel();
    }
  }, [cancel, clearTimer]);

  const resetStatus = useCallback(() => {
    if (activeRef.current) return;
    setErrorMessage(null);
    setInterimTranscript('');
    setStatus(getSpeechRecognitionConstructor() ? 'idle' : 'unavailable');
  }, []);

  const start = useCallback(() => {
    const RecognitionCtor = getSpeechRecognitionConstructor();
    if (!RecognitionCtor) {
      setStatus('unavailable');
      setErrorMessage('Voice input is not supported in this browser.');
      return;
    }

    // Prevent duplicate recognition sessions.
    if (activeRef.current) {
      return;
    }

    sessionIdRef.current += 1;
    const mySessionId = sessionIdRef.current;
    activeRef.current = true;
    hadTerminalOutcomeRef.current = false;
    finalBufferRef.current = '';

    setErrorMessage(null);
    setInterimTranscript('');
    setFinalTranscript('');
    setStatus('listening');

    const recognition = new RecognitionCtor();
    recognition.lang = lang;
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognitionRef.current = recognition;

    timeoutRef.current = window.setTimeout(() => {
      if (sessionIdRef.current !== mySessionId || !activeRef.current) return;
      try {
        recognition.stop();
      } catch {
        cleanupInstance('abort');
      }
    }, maxDurationMs);

    recognition.onstart = () => {
      if (sessionIdRef.current !== mySessionId || !mountedRef.current) return;
      setStatus('listening');
    };

    recognition.onresult = (event) => {
      if (sessionIdRef.current !== mySessionId || !mountedRef.current) return;

      const finalParts: string[] = [];
      const interimParts: string[] = [];

      for (let i = 0; i < event.results.length; i += 1) {
        const result = event.results[i];
        const text = result?.[0]?.transcript ?? '';
        if (!text) continue;
        if (result.isFinal) {
          finalParts.push(text.trim());
        } else {
          interimParts.push(text.trim());
        }
      }

      const combinedInterim = interimParts.join(' ').trim().slice(0, maxTranscriptLength);
      const combinedFinal = finalParts.join(' ').trim().slice(0, maxTranscriptLength);

      setInterimTranscript(combinedInterim);

      if (combinedFinal) {
        finalBufferRef.current = combinedFinal;
        setFinalTranscript(combinedFinal);
        setInterimTranscript('');
        setStatus('transcript_ready');
        hadTerminalOutcomeRef.current = true;
        onFinalTranscriptRef.current?.(combinedFinal);
      }
    };

    recognition.onerror = (event) => {
      if (sessionIdRef.current !== mySessionId || !mountedRef.current) return;
      clearTimer();
      activeRef.current = false;
      recognitionRef.current = null;
      hadTerminalOutcomeRef.current = true;
      setInterimTranscript('');

      switch (event.error) {
        case 'not-allowed':
        case 'service-not-allowed':
          setStatus('permission_denied');
          setErrorMessage(
            'Microphone permission denied. Allow microphone access or type your question.',
          );
          break;
        case 'no-speech':
          setStatus('no_speech');
          setErrorMessage('No speech detected. Try speaking again or type your question.');
          break;
        case 'audio-capture':
          setStatus('unavailable');
          setErrorMessage('No microphone available. You can type your question below.');
          break;
        case 'network':
          setStatus('error');
          setErrorMessage(
            'Speech recognition network error. Check your connection or type your question.',
          );
          break;
        case 'aborted':
          setStatus('idle');
          setErrorMessage(null);
          break;
        default:
          setStatus('error');
          setErrorMessage('Voice recognition failed. Please try again or type your question.');
          break;
      }
    };

    recognition.onend = () => {
      if (sessionIdRef.current !== mySessionId || !mountedRef.current) return;
      clearTimer();
      activeRef.current = false;
      recognitionRef.current = null;
      setInterimTranscript('');

      if (!hadTerminalOutcomeRef.current) {
        if (finalBufferRef.current) {
          setStatus('transcript_ready');
        } else {
          setStatus('idle');
        }
      }
    };

    try {
      recognition.start();
    } catch {
      cleanupInstance('abort');
      if (mountedRef.current && sessionIdRef.current === mySessionId) {
        setStatus('error');
        setErrorMessage('Unable to start microphone recognition.');
      }
    }
  }, [cleanupInstance, clearTimer, lang, maxDurationMs, maxTranscriptLength]);

  return {
    isSupported,
    status,
    isListening: status === 'listening',
    interimTranscript,
    finalTranscript,
    errorMessage,
    start,
    stop,
    cancel,
    resetStatus,
  };
}
