import { useCallback, useEffect, useRef, useState } from 'react';

export interface UseSpeechSynthesisOptions {
  preferredLang?: string;
  contextKey?: string;
}

export interface UseSpeechSynthesisResult {
  isSupported: boolean;
  speakingId: string | null;
  isSpeaking: boolean;
  speak: (id: string, text: string) => void;
  stop: () => void;
}

export function isSpeechSynthesisSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.speechSynthesis?.speak === 'function' &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  );
}

function selectEnglishVoice(preferredLang: string): SpeechSynthesisVoice | null {
  if (!isSpeechSynthesisSupported() || typeof window.speechSynthesis.getVoices !== 'function') {
    return null;
  }
  const voices = window.speechSynthesis.getVoices();
  if (!voices || voices.length === 0) return null;

  const target = preferredLang.toLowerCase();
  const exact = voices.find((v) => v.lang.toLowerCase() === target);
  if (exact) return exact;

  const enIn = voices.find((v) => v.lang.toLowerCase().startsWith('en-in'));
  if (enIn) return enIn;

  return voices.find((v) => v.lang.toLowerCase().startsWith('en')) ?? null;
}

export function useSpeechSynthesis(
  options: UseSpeechSynthesisOptions = {},
): UseSpeechSynthesisResult {
  const { preferredLang = 'en-IN', contextKey } = options;
  const isSupported = isSpeechSynthesisSupported();

  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const playbackIdRef = useRef(0);

  const stop = useCallback(() => {
    playbackIdRef.current += 1;
    if (isSpeechSynthesisSupported()) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore browser cancel errors.
      }
    }
    if (mountedRef.current) {
      setSpeakingId(null);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      playbackIdRef.current += 1;
      if (isSpeechSynthesisSupported()) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // Ignore unmount cancel errors.
        }
      }
    };
  }, []);

  useEffect(() => {
    if (contextKey === undefined) return;
    stop();
  }, [contextKey, stop]);

  const speak = useCallback(
    (id: string, text: string) => {
      const clean = text.trim();
      if (!clean || !isSpeechSynthesisSupported()) return;

      // Cancel any active playback first to prevent overlapping speech.
      playbackIdRef.current += 1;
      const myPlaybackId = playbackIdRef.current;

      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore cancel errors before starting fresh utterance.
      }

      const utterance = new SpeechSynthesisUtterance(clean);
      utterance.lang = preferredLang;
      const voice = selectEnglishVoice(preferredLang);
      if (voice) {
        utterance.voice = voice;
      }

      utterance.onend = () => {
        if (playbackIdRef.current !== myPlaybackId || !mountedRef.current) return;
        setSpeakingId(null);
      };
      utterance.onerror = () => {
        if (playbackIdRef.current !== myPlaybackId || !mountedRef.current) return;
        setSpeakingId(null);
      };

      setSpeakingId(id);
      try {
        window.speechSynthesis.speak(utterance);
      } catch {
        if (playbackIdRef.current === myPlaybackId && mountedRef.current) {
          setSpeakingId(null);
        }
      }
    },
    [preferredLang],
  );

  return {
    isSupported,
    speakingId,
    isSpeaking: speakingId !== null,
    speak,
    stop,
  };
}
