import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assertClientBuildExists, createApp } from '../src/app.js';
import { parseEnv } from '../src/config/env.js';
import { loadServerDotenv, SERVER_ENV_PATH } from '../src/config/loadEnv.js';
import { User } from '../src/models/User.js';
import { bootstrapAdminOnStartup, upsertAdminUser } from '../src/services/adminBootstrap.service.js';

describe('Phase 4B — Production Static Serving, SPA Routing, and Security', () => {
  let tempDistDir: string;

  beforeAll(() => {
    tempDistDir = fs.mkdtempSync(path.join(os.tmpdir(), 'krikbuzz-prod-dist-'));
    fs.mkdirSync(path.join(tempDistDir, 'assets'), { recursive: true });
    fs.writeFileSync(
      path.join(tempDistDir, 'index.html'),
      '<!doctype html><html><body><div id="root"></div><script src="/assets/app.a1b2c3d4.js"></script></body></html>',
    );
    fs.writeFileSync(
      path.join(tempDistDir, 'assets', 'app.a1b2c3d4.js'),
      'console.log("krikbuzz");',
    );
    fs.writeFileSync(
      path.join(tempDistDir, 'assets', 'style.a1b2c3d4.css'),
      'body { background: #090e17; }',
    );
    fs.writeFileSync(
      path.join(tempDistDir, 'manifest.webmanifest'),
      JSON.stringify({ name: 'Krikbuzz Live', short_name: 'Krikbuzz', display: 'standalone' }),
    );
    fs.writeFileSync(
      path.join(tempDistDir, 'sw.js'),
      'self.addEventListener("fetch", () => {});',
    );
    fs.mkdirSync(path.join(tempDistDir, 'icons'), { recursive: true });
    fs.writeFileSync(path.join(tempDistDir, 'icons', 'icon-192.png'), Buffer.from([137, 80, 78, 71]));
  });

  afterAll(() => {
    fs.rmSync(tempDistDir, { recursive: true, force: true });
  });

  it('throws a clear error when compiled frontend build is missing', () => {
    const missingDir = path.join(tempDistDir, 'does-not-exist');
    expect(() => assertClientBuildExists(missingDir)).toThrow(/Compiled frontend build is missing/i);
  });

  it('serves index.html, SPA routes, hashed assets with immutable cache, and 404s for missing assets or unknown APIs', async () => {
    const app = createApp({
      serveStatic: true,
      clientDistDir: tempDistDir,
      trustProxy: 1,
    });

    expect(app.get('trust proxy')).toBe(1);

    // Health contract
    const health = await request(app).get('/api/health');
    expect(health.status).toBe(200);
    expect(health.body).toEqual({ status: 'ok' });

    // Unknown API returns JSON 404, never HTML
    const api404 = await request(app).get('/api/unknown-endpoint');
    expect(api404.status).toBe(404);
    expect(api404.headers['content-type']).toMatch(/application\/json/);
    expect(api404.body).toEqual({ error: 'Not Found', path: '/api/unknown-endpoint' });

    // Root & SPA route refresh return index.html with no-cache
    const rootRes = await request(app).get('/');
    expect(rootRes.status).toBe(200);
    expect(rootRes.headers['content-type']).toMatch(/text\/html/);
    expect(rootRes.headers['cache-control']).toContain('no-cache');
    const csp = rootRes.headers['content-security-policy'] ?? '';
    expect(csp).toContain("connect-src 'self' ws://localhost:5173");
    expect(csp).not.toMatch(/connect-src[^;]*\bws:\s/);
    expect(csp).not.toMatch(/connect-src[^;]*\bwss:\b/);
    expect(rootRes.text).toContain('id="root"');

    const spaRouteRes = await request(app).get('/login');
    expect(spaRouteRes.status).toBe(200);
    expect(spaRouteRes.headers['content-type']).toMatch(/text\/html/);
    expect(spaRouteRes.headers['cache-control']).toContain('no-cache');

    // Hashed Vite assets return proper MIME types and immutable caching
    const jsRes = await request(app).get('/assets/app.a1b2c3d4.js');
    expect(jsRes.status).toBe(200);
    expect(jsRes.headers['content-type']).toMatch(/javascript/);
    expect(jsRes.headers['cache-control']).toBe('public, max-age=31536000, immutable');

    const cssRes = await request(app).get('/assets/style.a1b2c3d4.css');
    expect(cssRes.status).toBe(200);
    expect(cssRes.headers['content-type']).toMatch(/text\/css/);
    expect(cssRes.headers['cache-control']).toBe('public, max-age=31536000, immutable');

    // Missing static assets return 404, not index.html
    const missingJs = await request(app).get('/assets/missing.deadbeef.js');
    expect(missingJs.status).toBe(404);
    expect(missingJs.headers['content-type']).not.toMatch(/text\/html/);

    const missingFavicon = await request(app).get('/favicon.ico');
    expect(missingFavicon.status).toBe(404);

    // PWA manifest, icon, and service worker served with non-immutable caching
    const manifestRes = await request(app).get('/manifest.webmanifest');
    expect(manifestRes.status).toBe(200);
    expect(manifestRes.headers['cache-control']).toContain('no-cache');

    const swRes = await request(app).get('/sw.js');
    expect(swRes.status).toBe(200);
    expect(swRes.headers['content-type']).toMatch(/javascript/);
    expect(swRes.headers['cache-control']).toContain('no-cache');

    const iconRes = await request(app).get('/icons/icon-192.png');
    expect(iconRes.status).toBe(200);
    expect(iconRes.headers['content-type']).toMatch(/image\/png/);

    // Non-GET/HEAD requests do not fall back to index.html
    const postRoot = await request(app).post('/');
    expect(postRoot.status).toBe(404);
    expect(postRoot.headers['content-type']).toMatch(/application\/json/);
  });

  it('enforces production JWT_SECRET length and keeps ADMIN_BOOTSTRAP_ON_STARTUP disabled by default', () => {
    expect(() =>
      parseEnv({
        NODE_ENV: 'production',
        JWT_SECRET: 'too-short',
      }),
    ).toThrow(/JWT_SECRET must be at least 32 characters in production/i);

    const validProd = parseEnv({
      NODE_ENV: 'production',
      JWT_SECRET: 'a-very-strong-production-secret-key-at-least-32-chars',
    });
    expect(validProd.ADMIN_BOOTSTRAP_ON_STARTUP).toBe(false);
    expect(validProd.SIMULATOR_INTERVAL_MS).toBe(2500);
  });

  it('safely bootstraps admin without promoting fans, overwriting existing admin passwords, or creating duplicates under concurrency', async () => {
    const mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
    await User.syncIndexes();

    try {
      // Invalid config fails safely
      await expect(
        bootstrapAdminOnStartup({ email: 'not-an-email', password: 'strong-password-123' }),
      ).rejects.toThrow(/Valid ADMIN_EMAIL/i);
      await expect(
        bootstrapAdminOnStartup({ email: 'admin@example.com', password: 'short' }),
      ).rejects.toThrow(/min 8 chars/i);

      // Existing fan account is NEVER silently promoted
      await User.create({
        name: 'Regular Fan',
        email: 'fan@example.com',
        passwordHash: await bcrypt.hash('fan-pass-123', 10),
        role: 'fan',
      });
      await expect(
        bootstrapAdminOnStartup({ email: 'fan@example.com', password: 'admin-pass-123' }),
      ).rejects.toThrow(/Refusing to promote/i);
      await expect(
        upsertAdminUser({ email: 'fan@example.com', password: 'admin-pass-123' }),
      ).rejects.toThrow(/Refusing to promote/i);
      const fanAfter = await User.findOne({ email: 'fan@example.com' }).lean();
      expect(fanAfter?.role).toBe('fan');

      // Concurrent startup bootstrap creates exactly 1 admin
      const [r1, r2] = await Promise.all([
        bootstrapAdminOnStartup({ email: 'admin@example.com', password: 'original-admin-pass' }),
        bootstrapAdminOnStartup({ email: 'admin@example.com', password: 'original-admin-pass' }),
      ]);
      expect(r1.role).toBe('admin');
      expect(r2.role).toBe('admin');
      expect(await User.countDocuments({ email: 'admin@example.com' })).toBe(1);

      const originalAdmin = await User.findOne({ email: 'admin@example.com' }).lean();
      const originalHash = originalAdmin?.passwordHash;

      // Repeated startup bootstrap with a different password does NOT overwrite existing admin's password
      const repeat = await bootstrapAdminOnStartup({
        email: 'admin@example.com',
        password: 'different-password-999',
      });
      expect(repeat.created).toBe(false);
      const adminAfterRepeat = await User.findOne({ email: 'admin@example.com' }).lean();
      expect(adminAfterRepeat?.passwordHash).toBe(originalHash);
    } finally {
      await mongoose.disconnect();
      await mongo.stop();
    }
  });

  it('loads .env independently of cwd while preserving external env precedence and tolerating missing .env', () => {
    expect(SERVER_ENV_PATH.replace(/\\/g, '/')).toMatch(/\/server\/\.env$/);

    const missingPath = path.join(tempDistDir, 'nonexistent.env');
    expect(loadServerDotenv(missingPath)).toBe(false);

    const envFile = path.join(tempDistDir, 'test-prod.env');
    fs.writeFileSync(
      envFile,
      [
        'KRIKBUZZ_TEST_FROM_FILE=file-value',
        'KRIKBUZZ_TEST_OVERRIDE=from-file-should-not-win',
      ].join('\n'),
    );

    const prevFileVar = process.env.KRIKBUZZ_TEST_FROM_FILE;
    const prevOverrideVar = process.env.KRIKBUZZ_TEST_OVERRIDE;
    try {
      delete process.env.KRIKBUZZ_TEST_FROM_FILE;
      process.env.KRIKBUZZ_TEST_OVERRIDE = 'external-platform-value';

      expect(loadServerDotenv(envFile)).toBe(true);
      expect(process.env.KRIKBUZZ_TEST_FROM_FILE).toBe('file-value');
      expect(process.env.KRIKBUZZ_TEST_OVERRIDE).toBe('external-platform-value');
    } finally {
      if (prevFileVar === undefined) delete process.env.KRIKBUZZ_TEST_FROM_FILE;
      else process.env.KRIKBUZZ_TEST_FROM_FILE = prevFileVar;
      if (prevOverrideVar === undefined) delete process.env.KRIKBUZZ_TEST_OVERRIDE;
      else process.env.KRIKBUZZ_TEST_OVERRIDE = prevOverrideVar;
    }
  });
});
