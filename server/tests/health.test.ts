import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';

describe('Health and Status Endpoints', () => {
  const app = createApp();

  it('GET /api/health returns exact {"status":"ok"} contract', async () => {
    const response = await request(app).get('/api/health');

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toMatch(/application\/json/);
    expect(response.body).toEqual({ status: 'ok' });
  });

  it('GET /api/status reports honest database connectivity status', async () => {
    const response = await request(app).get('/api/status');

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('ok');
    expect(response.body.service).toBe('krikbuzz-live-server');
    expect(['connected', 'disconnected', 'not_configured']).toContain(response.body.database);
    expect(typeof response.body.uptimeSeconds).toBe('number');
    expect(typeof response.body.timestamp).toBe('string');
  });

  it('GET /api/non-existent returns 404 JSON error', async () => {
    const response = await request(app).get('/api/non-existent');

    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({ error: 'Not Found' });
  });
});
