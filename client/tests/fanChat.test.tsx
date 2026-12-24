import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FanChatPanel } from '../src/components/chat/FanChatPanel';
import { AuthProvider } from '../src/context/AuthContext';
import type { ChatMessageData } from '../src/types/api';

function renderChat(ui: ReactNode, queryClient?: QueryClient) {
  const qc =
    queryClient ??
    new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
  return {
    queryClient: qc,
    ...render(
      createElement(
        QueryClientProvider,
        { client: qc },
        createElement(MemoryRouter, null, createElement(AuthProvider, null, ui)),
      ),
    ),
  };
}

describe('FanChatPanel (M5)', () => {
  afterEach(() => {
    cleanup();
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it('shows login prompt to guests and fan-only restriction to admins', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/api/matches/demo/chat')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({ matchId: 'demo', messages: [], nextCursor: null, hasMore: false }),
        });
      }
      if (url.endsWith('/api/auth/me')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              user: { id: 'admin1', name: 'Admin', email: 'a@example.com', role: 'admin' },
            }),
        });
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
    });
    vi.stubGlobal('fetch', fetchMock);

    // Guest view
    renderChat(<FanChatPanel matchId="demo" connectionStatus="live" />);
    expect(await screen.findByText(/Sign in as a fan to join live match chat/i)).toBeInTheDocument();

    cleanup();
    localStorage.setItem('krikbuzz_auth_token', 'admin-jwt');
    renderChat(<FanChatPanel matchId="demo" connectionStatus="live" />);
    expect(await screen.findByText(/Chat posting is restricted to fan accounts/i)).toBeInTheDocument();
  });

  it('handles pending moderation, abusive rejection (422), rate limit (429), AI failure (503), and safe HTML rendering', async () => {
    localStorage.setItem('krikbuzz_auth_token', 'fan-jwt');
    let postCall = 0;

    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith('/api/auth/me')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              user: { id: 'u1', name: 'Aarav', email: 'aarav@example.com', role: 'fan' },
            }),
        });
      }
      if (url.includes('/api/matches/demo/chat') && (!init?.method || init.method === 'GET')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              matchId: 'demo',
              messages: [
                {
                  id: 'm1',
                  matchId: 'demo',
                  userId: 'u2',
                  displayName: 'Diya',
                  text: '<script>alert("xss")</script> What a yorker!',
                  createdAt: '2026-12-24T10:00:00.000Z',
                },
              ],
              nextCursor: null,
              hasMore: false,
            }),
        });
      }
      if (url.endsWith('/api/matches/demo/chat') && init?.method === 'POST') {
        postCall += 1;
        if (postCall === 1) {
          return Promise.resolve({
            ok: false,
            status: 422,
            json: () => Promise.resolve({ error: 'Message rejected by fan chat moderation' }),
          });
        }
        if (postCall === 2) {
          return Promise.resolve({
            ok: false,
            status: 429,
            json: () => Promise.resolve({ error: 'Rate limit exceeded. Try again in 5s.' }),
          });
        }
        if (postCall === 3) {
          return Promise.resolve({
            ok: false,
            status: 503,
            json: () => Promise.resolve({ error: 'AI moderation is temporarily unavailable.' }),
          });
        }
        return new Promise((resolve) =>
          setTimeout(
            () =>
              resolve({
                ok: true,
                status: 201,
                json: () =>
                  Promise.resolve({
                    message: {
                      id: 'm2',
                      matchId: 'demo',
                      userId: 'u1',
                      displayName: 'Aarav',
                      text: 'Go Mumbai!',
                      createdAt: '2026-12-24T10:01:00.000Z',
                    },
                  }),
              }),
            40,
          ),
        );
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
    });

    vi.stubGlobal('fetch', fetchMock);

    const { queryClient } = renderChat(<FanChatPanel matchId="demo" connectionStatus="live" />);

    // Renders HTML-like text safely as plain text
    expect(
      await screen.findByText('<script>alert("xss")</script> What a yorker!'),
    ).toBeInTheDocument();

    const input = await screen.findByLabelText(/Send a fan chat message/i);
    const sendBtn = screen.getByRole('button', { name: /Send message/i });

    // 422 abusive rejection preserves draft
    fireEvent.change(input, { target: { value: 'Bad message' } });
    fireEvent.click(sendBtn);
    expect(await screen.findByText(/Message rejected by fan chat moderation/i)).toBeInTheDocument();
    expect((input as HTMLInputElement).value).toBe('Bad message');

    // 429 rate limit
    fireEvent.click(sendBtn);
    expect(await screen.findByText(/Rate limit exceeded/i)).toBeInTheDocument();

    // 503 AI unavailable
    fireEvent.click(sendBtn);
    expect(await screen.findByText(/AI moderation is temporarily unavailable/i)).toBeInTheDocument();

    // Valid send shows pending state ("Checking...") then deduplicates WS echo with HTTP response
    fireEvent.change(input, { target: { value: 'Go Mumbai!' } });
    fireEvent.click(sendBtn);
    expect(await screen.findByText(/Checking\.\.\./i)).toBeInTheDocument();
    expect(await screen.findByText('Go Mumbai!')).toBeInTheDocument();

    // Inject duplicate WS echo for 'm2' -> still only 1 element with 'Go Mumbai!'
    queryClient.setQueryData<ChatMessageData[]>(['chat-live', 'demo'], [
      {
        id: 'm2',
        matchId: 'demo',
        userId: 'u1',
        displayName: 'Aarav',
        text: 'Go Mumbai!',
        createdAt: '2026-12-24T10:01:00.000Z',
      },
    ]);
    expect(screen.getAllByText('Go Mumbai!')).toHaveLength(1);
  });
});
