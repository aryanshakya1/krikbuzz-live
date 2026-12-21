import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import App from '../src/App';

describe('App', () => {
  it('renders Krikbuzz Live branding and checks backend health', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.endsWith('/api/health')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ status: 'ok' }),
        });
      }
      return Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve({
            status: 'ok',
            service: 'krikbuzz-live-server',
            database: 'not_configured',
            uptimeSeconds: 12,
            timestamp: new Date().toISOString(),
          }),
      });
    });

    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    expect(screen.getByText('Krikbuzz Live')).toBeInTheDocument();
    expect(await screen.findByText('API Online')).toBeInTheDocument();
    expect(screen.getByText('GET /api/health → ok')).toBeInTheDocument();

    vi.unstubAllGlobals();
  });
});
