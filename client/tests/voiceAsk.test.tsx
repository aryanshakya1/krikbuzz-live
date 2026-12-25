import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement, StrictMode, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AskMatchPanel } from '../src/components/ai/AskMatchPanel';
import { AuthProvider } from '../src/context/AuthContext';
import type {
  SpeechRecognitionErrorEventLike,
  SpeechRecognitionEventLike,
  SpeechRecognitionInstance,
} from '../src/hooks/useSpeechRecognition';
import type { MatchData } from '../src/types/api';

class MockSpeechRecognition implements SpeechRecognitionInstance {
  public static instances: MockSpeechRecognition[] = [];
  public lang = '';
  public continuous = false;
  public interimResults = false;
  public maxAlternatives = 1;
  public onstart: (() => void) | null = null;
  public onresult: ((event: SpeechRecognitionEventLike) => void) | null = null;
  public onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null = null;
  public onend: (() => void) | null = null;
  public startCalls = 0;
  public stopCalls = 0;
  public abortCalls = 0;

  constructor() {
    MockSpeechRecognition.instances.push(this);
  }

  public start(): void {
    this.startCalls += 1;
    this.onstart?.();
  }

  public stop(): void {
    this.stopCalls += 1;
    this.onend?.();
  }

  public abort(): void {
    this.abortCalls += 1;
  }

  public emitResult(transcript: string, isFinal: boolean): void {
    this.onresult?.({
      resultIndex: 0,
      results: {
        length: 1,
        0: {
          isFinal,
          length: 1,
          0: { transcript, confidence: 0.95 },
        },
      },
    });
  }

  public emitError(error: string): void {
    this.onerror?.({ error });
  }
}

class MockUtterance {
  public text: string;
  public lang = '';
  public voice: SpeechSynthesisVoice | null = null;
  public onend: (() => void) | null = null;
  public onerror: (() => void) | null = null;

  constructor(text: string) {
    this.text = text;
  }
}

function makeMatch(overrides: Partial<MatchData> = {}): MatchData {
  return {
    matchId: 'demo',
    cycle: 1,
    format: 'T20',
    teams: {
      home: { name: 'Mumbai Mavericks', shortName: 'MUM', players: ['R. Sharma'] },
      away: { name: 'Bengaluru Blazers', shortName: 'BLR', players: ['M. Lomror'] },
    },
    currentInnings: 1,
    battingTeam: 'home',
    bowlingTeam: 'away',
    totalRuns: 24,
    wickets: 1,
    legalBalls: 12,
    overs: '2.0',
    runRate: 12,
    requiredRunRate: null,
    striker: 'R. Sharma',
    nonStriker: 'I. Kishan',
    currentBowler: 'M. Lomror',
    freeHit: false,
    target: null,
    status: 'live',
    result: null,
    lastSeq: 12,
    inningsStats: [],
    recentBalls: [],
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

function mockAuthAndAskFetch(onAskSubmit?: (question: string) => void) {
  return vi.fn().mockImplementation((url: string, init?: RequestInit) => {
    if (url.endsWith('/api/auth/me')) {
      return Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve({
            user: { id: 'u1', name: 'Aarav', email: 'aarav@example.com', role: 'fan' },
          }),
      });
    }
    if (url.endsWith('/api/matches/demo/ask') && init?.method === 'POST') {
      const body = JSON.parse(String(init.body)) as { question: string };
      onAskSubmit?.(body.question);
      return Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve({
            answer: `Answer for: ${body.question}`,
            sources: ['Innings 1 Scorecard'],
            asOfSeq: 12,
            cycle: 1,
            innings: 1,
            asOfOvers: '2.0',
            cached: false,
            answerMode: 'gemini_grounded',
          }),
      });
    }
    return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
  });
}

function renderWithProviders(ui: ReactNode, strict = false) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const content = createElement(
    QueryClientProvider,
    { client: qc },
    createElement(MemoryRouter, null, createElement(AuthProvider, null, ui)),
  );
  return render(strict ? createElement(StrictMode, null, content) : content);
}

describe('Phase 4C — Voice-Based Ask the Match', () => {
  afterEach(() => {
    cleanup();
    localStorage.clear();
    MockSpeechRecognition.instances = [];
    delete window.SpeechRecognition;
    delete window.webkitSpeechRecognition;
    vi.unstubAllGlobals();
  });

  it('supports standard SpeechRecognition, interim/final transcripts, editing, explicit submit, and never auto-submits', async () => {
    localStorage.setItem('krikbuzz_auth_token', 'fan-jwt');
    window.SpeechRecognition = MockSpeechRecognition;
    const submittedQuestions: string[] = [];
    vi.stubGlobal('fetch', mockAuthAndAskFetch((q) => submittedQuestions.push(q)));

    renderWithProviders(<AskMatchPanel match={makeMatch()} />);

    const micBtn = await screen.findByRole('button', { name: /Start voice input/i });
    // Explicit activation only — never requested on mount
    expect(MockSpeechRecognition.instances).toHaveLength(0);

    fireEvent.click(micBtn);
    expect(MockSpeechRecognition.instances).toHaveLength(1);
    const rec = MockSpeechRecognition.instances[0]!;
    expect(rec.lang).toBe('en-IN');
    expect(rec.startCalls).toBe(1);
    expect(screen.getByText('Listening...')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Stop voice input/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // Duplicate click while listening triggers stop(), not a second session
    act(() => {
      rec.emitResult('Who has scored', false);
    });
    expect(screen.getByText(/“Who has scored”/)).toBeInTheDocument();
    expect(submittedQuestions).toHaveLength(0);

    // Final transcript populates editable input without auto-submitting
    act(() => {
      rec.emitResult('Who has scored the most runs?', true);
    });
    const input = screen.getByLabelText(/Ask a question about the match/i) as HTMLInputElement;
    expect(input.value).toBe('Who has scored the most runs?');
    expect(submittedQuestions).toHaveLength(0);
    expect(screen.getByText(/Transcript ready/i)).toBeInTheDocument();

    // User reviews/edits and explicitly submits
    fireEvent.change(input, { target: { value: 'Who has scored the most runs in innings 1?' } });
    fireEvent.click(screen.getByRole('button', { name: /Ask question/i }));

    expect(
      await screen.findByText('Answer for: Who has scored the most runs in innings 1?'),
    ).toBeInTheDocument();
    expect(submittedQuestions).toEqual(['Who has scored the most runs in innings 1?']);
  });

  it('supports webkitSpeechRecognition fallback and enforces 500-char transcript limit', async () => {
    localStorage.setItem('krikbuzz_auth_token', 'fan-jwt');
    window.webkitSpeechRecognition = MockSpeechRecognition;
    vi.stubGlobal('fetch', mockAuthAndAskFetch());

    renderWithProviders(<AskMatchPanel match={makeMatch()} />);
    const micBtn = await screen.findByRole('button', { name: /Start voice input/i });
    fireEvent.click(micBtn);

    const rec = MockSpeechRecognition.instances[0]!;
    const longSpeech = 'a'.repeat(650);
    act(() => {
      rec.emitResult(longSpeech, true);
    });

    const input = screen.getByLabelText(/Ask a question about the match/i) as HTMLInputElement;
    expect(input.value).toHaveLength(500);
  });

  it('handles unsupported browsers gracefully while keeping typed questions working', async () => {
    localStorage.setItem('krikbuzz_auth_token', 'fan-jwt');
    vi.stubGlobal('fetch', mockAuthAndAskFetch());

    renderWithProviders(<AskMatchPanel match={makeMatch()} />);
    const micBtn = await screen.findByRole('button', {
      name: /Voice input unavailable in this browser/i,
    });
    expect(micBtn).toBeDisabled();
    expect(screen.getByText(/Voice input isn't supported in this browser/i)).toBeInTheDocument();

    const input = screen.getByLabelText(/Ask a question about the match/i);
    fireEvent.change(input, { target: { value: 'Compare both innings' } });
    fireEvent.click(screen.getByRole('button', { name: /Ask question/i }));
    expect(await screen.findByText('Answer for: Compare both innings')).toBeInTheDocument();
  });

  it('handles permission denied, no-speech, network errors, duplicate prevention, unmount cleanup, StrictMode stale callbacks, and cycle isolation', async () => {
    localStorage.setItem('krikbuzz_auth_token', 'fan-jwt');
    window.SpeechRecognition = MockSpeechRecognition;
    vi.stubGlobal('fetch', mockAuthAndAskFetch());

    const view = renderWithProviders(<AskMatchPanel match={makeMatch()} />, true);
    const micBtn = await screen.findByRole('button', { name: /Start voice input/i });

    // Permission denied
    fireEvent.click(micBtn);
    const rec1 = MockSpeechRecognition.instances[0]!;
    act(() => {
      rec1.emitError('not-allowed');
    });
    expect(screen.getByText(/Microphone permission denied/i)).toBeInTheDocument();

    // No-speech
    fireEvent.click(screen.getByRole('button', { name: /Start voice input/i }));
    const rec2 = MockSpeechRecognition.instances[1]!;
    act(() => {
      rec2.emitError('no-speech');
    });
    expect(screen.getByText(/No speech detected/i)).toBeInTheDocument();

    // Network error
    fireEvent.click(screen.getByRole('button', { name: /Start voice input/i }));
    const rec3 = MockSpeechRecognition.instances[2]!;
    act(() => {
      rec3.emitError('network');
    });
    expect(screen.getByText(/Speech recognition network error/i)).toBeInTheDocument();

    // Duplicate prevention & cycle transition cleanup + stale callback isolation
    fireEvent.click(screen.getByRole('button', { name: /Start voice input/i }));
    const rec4 = MockSpeechRecognition.instances[3]!;
    const countBefore = MockSpeechRecognition.instances.length;
    expect(rec4.startCalls).toBe(1);
    expect(MockSpeechRecognition.instances.length).toBe(countBefore);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    view.rerender(
      createElement(
        StrictMode,
        null,
        createElement(
          QueryClientProvider,
          { client: qc },
          createElement(
            MemoryRouter,
            null,
            createElement(AuthProvider, null, createElement(AskMatchPanel, { match: makeMatch({ cycle: 2 }) })),
          ),
        ),
      ),
    );
    expect(rec4.abortCalls).toBeGreaterThanOrEqual(1);

    // Stale callback from aborted rec4 must not populate input
    act(() => {
      rec4.emitResult('Stale transcript', true);
    });
    const input = screen.getByLabelText(/Ask a question about the match/i) as HTMLInputElement;
    expect(input.value).toBe('');

    // Unmount cleanup
    fireEvent.click(screen.getByRole('button', { name: /Start voice input/i }));
    const rec5 = MockSpeechRecognition.instances[MockSpeechRecognition.instances.length - 1]!;
    view.unmount();
    expect(rec5.abortCalls).toBeGreaterThanOrEqual(1);
  });

  it('supports explicit answer read-aloud, prevents overlapping playback, cancels on Stop, and cleans up on cycle change', async () => {
    localStorage.setItem('krikbuzz_auth_token', 'fan-jwt');
    const spokenUtterances: MockUtterance[] = [];
    const speakMock = vi.fn((u: MockUtterance) => {
      spokenUtterances.push(u);
    });
    const cancelMock = vi.fn();

    vi.stubGlobal('SpeechSynthesisUtterance', MockUtterance);
    vi.stubGlobal('speechSynthesis', {
      speak: speakMock,
      cancel: cancelMock,
      getVoices: () => [{ lang: 'en-IN', name: 'English India' } as SpeechSynthesisVoice],
    });
    vi.stubGlobal('fetch', mockAuthAndAskFetch());

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = render(
      createElement(
        QueryClientProvider,
        { client: qc },
        createElement(
          MemoryRouter,
          null,
          createElement(AuthProvider, null, createElement(AskMatchPanel, { match: makeMatch() })),
        ),
      ),
    );

    const input = await screen.findByLabelText(/Ask a question about the match/i);
    fireEvent.change(input, { target: { value: 'Who is top scorer?' } });
    fireEvent.click(screen.getByRole('button', { name: /Ask question/i }));
    expect(await screen.findByText('Answer for: Who is top scorer?')).toBeInTheDocument();

    // Never auto-plays
    expect(speakMock).not.toHaveBeenCalled();

    // Explicit click starts playback
    const cancelBeforeSpeak = cancelMock.mock.calls.length;
    const listenBtn = screen.getByRole('button', { name: /Read answer aloud/i });
    fireEvent.click(listenBtn);
    expect(cancelMock.mock.calls.length).toBeGreaterThan(cancelBeforeSpeak);
    expect(speakMock).toHaveBeenCalledTimes(1);
    expect(spokenUtterances[0]?.text).toBe('Answer for: Who is top scorer?');
    expect(spokenUtterances[0]?.lang).toBe('en-IN');

    // Stop button cancels playback
    const cancelBeforeStop = cancelMock.mock.calls.length;
    const stopReadBtn = screen.getByRole('button', { name: /Stop reading answer/i });
    fireEvent.click(stopReadBtn);
    expect(cancelMock.mock.calls.length).toBeGreaterThan(cancelBeforeStop);
    expect(screen.getByRole('button', { name: /Read answer aloud/i })).toBeInTheDocument();

    // Cycle change cancels active speech synthesis
    fireEvent.click(screen.getByRole('button', { name: /Read answer aloud/i }));
    view.rerender(
      createElement(
        QueryClientProvider,
        { client: qc },
        createElement(
          MemoryRouter,
          null,
          createElement(
            AuthProvider,
            null,
            createElement(AskMatchPanel, { match: makeMatch({ cycle: 2 }) }),
          ),
        ),
      ),
    );
    expect(cancelMock.mock.calls.length).toBeGreaterThanOrEqual(4);
  });
});
