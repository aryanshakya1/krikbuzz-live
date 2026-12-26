import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import WebSocket from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../../..');

const PORT = 4319;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const WS_BASE_URL = `ws://127.0.0.1:${PORT}/ws`;

async function waitForHealth(timeoutMs = 15_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE_URL}/api/health`);
      if (res.ok) return;
    } catch {
      // Server still starting
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Production server did not become healthy in time');
}

function spawnProdServer(mongoUri: string): {
  proc: ChildProcess;
  logs: string[];
} {
  const logs: string[] = [];
  const proc = spawn(process.execPath, ['server/dist/index.js'], {
    cwd: ROOT_DIR,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(PORT),
      MONGODB_URI: mongoUri,
      JWT_SECRET: 'isolated-prod-smoke-test-jwt-secret-32chars',
      CLIENT_ORIGIN: BASE_URL,
      SIMULATOR_ENABLED: 'true',
      SIMULATOR_INTERVAL_MS: '2500',
      AI_ENABLED: 'false',
      ADMIN_BOOTSTRAP_ON_STARTUP: 'false',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  proc.stdout.on('data', (chunk) => logs.push(String(chunk)));
  proc.stderr.on('data', (chunk) => logs.push(String(chunk)));
  return { proc, logs };
}

async function stopProdServer(proc: ChildProcess): Promise<number | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      proc.kill('SIGKILL');
      resolve(null);
    }, 6000);
    proc.once('exit', (code) => {
      clearTimeout(timer);
      resolve(code);
    });
    proc.kill('SIGTERM');
  });
}

async function main() {
  const replset = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  const mongoUri = replset.getUri();

  let serverProc = spawnProdServer(mongoUri);
  try {
    await waitForHealth();

    const healthRes = await fetch(`${BASE_URL}/api/health`);
    const healthJson = await healthRes.json();
    if (healthRes.status !== 200 || JSON.stringify(healthJson) !== '{"status":"ok"}') {
      throw new Error(`Unexpected /api/health: ${healthRes.status} ${JSON.stringify(healthJson)}`);
    }

    const rootRes = await fetch(`${BASE_URL}/`);
    const rootHtml = await rootRes.text();
    if (
      rootRes.status !== 200 ||
      !rootRes.headers.get('content-type')?.includes('text/html') ||
      !rootRes.headers.get('cache-control')?.includes('no-cache') ||
      !rootHtml.includes('<div id="root">')
    ) {
      throw new Error(`Unexpected GET /: ${rootRes.status}`);
    }

    const spaRes = await fetch(`${BASE_URL}/login`);
    if (spaRes.status !== 200 || !spaRes.headers.get('content-type')?.includes('text/html')) {
      throw new Error(`Unexpected GET /login: ${spaRes.status}`);
    }

    const jsMatch = rootHtml.match(/\/assets\/[^"']+\.js/);
    const cssMatch = rootHtml.match(/\/assets\/[^"']+\.css/);
    if (!jsMatch || !cssMatch) {
      throw new Error('Could not locate hashed JS/CSS assets in compiled index.html');
    }

    const jsRes = await fetch(`${BASE_URL}${jsMatch[0]}`);
    const cssRes = await fetch(`${BASE_URL}${cssMatch[0]}`);
    if (
      jsRes.status !== 200 ||
      !jsRes.headers.get('content-type')?.includes('javascript') ||
      jsRes.headers.get('cache-control') !== 'public, max-age=31536000, immutable'
    ) {
      throw new Error(`Unexpected hashed JS response: ${jsRes.status}`);
    }
    if (
      cssRes.status !== 200 ||
      !cssRes.headers.get('content-type')?.includes('text/css') ||
      cssRes.headers.get('cache-control') !== 'public, max-age=31536000, immutable'
    ) {
      throw new Error(`Unexpected hashed CSS response: ${cssRes.status}`);
    }

    const missingAsset = await fetch(`${BASE_URL}/assets/missing.deadbeef.js`);
    if (missingAsset.status !== 404) {
      throw new Error(`Expected 404 for missing asset, got ${missingAsset.status}`);
    }

    const manifestRes = await fetch(`${BASE_URL}/manifest.webmanifest`);
    if (manifestRes.status !== 200 || !manifestRes.headers.get('cache-control')?.includes('no-cache')) {
      throw new Error(`Unexpected /manifest.webmanifest response: ${manifestRes.status}`);
    }
    const swRes = await fetch(`${BASE_URL}/sw.js`);
    if (
      swRes.status !== 200 ||
      !swRes.headers.get('content-type')?.includes('javascript') ||
      !swRes.headers.get('cache-control')?.includes('no-cache')
    ) {
      throw new Error(`Unexpected /sw.js response: ${swRes.status}`);
    }
    const iconRes = await fetch(`${BASE_URL}/icons/icon-192.png`);
    if (iconRes.status !== 200 || !iconRes.headers.get('content-type')?.includes('image/png')) {
      throw new Error(`Unexpected /icons/icon-192.png response: ${iconRes.status}`);
    }
    const api404 = await fetch(`${BASE_URL}/api/does-not-exist`);
    const api404Json = (await api404.json()) as { error?: string };
    if (api404.status !== 404 || api404Json.error !== 'Not Found') {
      throw new Error(`Expected JSON 404 for unknown API, got ${api404.status}`);
    }

    const signupRes = await fetch(`${BASE_URL}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Prod Smoke Fan',
        email: 'prodsmoke@example.com',
        password: 'secure-password-123',
      }),
    });
    if (signupRes.status !== 201) {
      throw new Error(`Signup failed: ${signupRes.status}`);
    }
    const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'prodsmoke@example.com',
        password: 'secure-password-123',
      }),
    });
    const loginJson = (await loginRes.json()) as { token?: string };
    if (loginRes.status !== 200 || !loginJson.token) {
      throw new Error(`Login failed: ${loginRes.status}`);
    }

    const matchesRes = await fetch(`${BASE_URL}/api/matches`);
    if (matchesRes.status !== 200) {
      throw new Error(`GET /api/matches failed: ${matchesRes.status}`);
    }

    const firstSeq = await new Promise<number>((resolve, reject) => {
      const ws = new WebSocket(`${WS_BASE_URL}?matchId=demo&since=0`);
      const timeout = setTimeout(() => {
        ws.close();
        reject(new Error('Timed out waiting for live ball over production WS'));
      }, 6000);
      ws.on('message', (raw) => {
        const msg = JSON.parse(String(raw)) as { type?: string; seq?: number };
        if (msg.type === 'ball' && typeof msg.seq === 'number') {
          clearTimeout(timeout);
          ws.close();
          resolve(msg.seq);
        }
      });
      ws.on('error', reject);
    });

    const ballsRes = await fetch(`${BASE_URL}/api/matches/demo/balls?since=0`);
    const ballsJson = (await ballsRes.json()) as { balls?: Array<{ seq: number }> };
    if (ballsRes.status !== 200 || !ballsJson.balls?.length) {
      throw new Error('GET /api/matches/demo/balls returned no committed deliveries');
    }

    const replayedSeqs = await new Promise<number[]>((resolve, reject) => {
      const ws = new WebSocket(`${WS_BASE_URL}?matchId=demo&since=0`);
      const seqs: number[] = [];
      const timeout = setTimeout(() => {
        ws.close();
        reject(new Error('Timed out waiting for WS sync'));
      }, 4000);
      ws.on('message', (raw) => {
        const msg = JSON.parse(String(raw)) as { type?: string; seq?: number };
        if (msg.type === 'ball' && typeof msg.seq === 'number') {
          seqs.push(msg.seq);
        }
        if (msg.type === 'sync') {
          clearTimeout(timeout);
          ws.close();
          resolve(seqs);
        }
      });
      ws.on('error', reject);
    });
    if (!replayedSeqs.includes(firstSeq)) {
      throw new Error(`WS replay did not include seq ${firstSeq}: ${JSON.stringify(replayedSeqs)}`);
    }

    const distAssetsDir = path.join(ROOT_DIR, 'client/dist/assets');
    const jsFiles = fs.readdirSync(distAssetsDir).filter((f) => f.endsWith('.js'));
    for (const file of jsFiles) {
      const content = fs.readFileSync(path.join(distAssetsDir, file), 'utf8');
      if (
        content.includes('isolated-prod-smoke-test-jwt-secret') ||
        /mongodb(?:\+srv)?:\/\//i.test(content) ||
        /AIza[0-9A-Za-z_-]{20,}/.test(content)
      ) {
        throw new Error(`Secret pattern detected in frontend bundle ${file}`);
      }
    }

    await stopProdServer(serverProc.proc);
    serverProc = spawnProdServer(mongoUri);
    await waitForHealth();
    const restartHealth = await fetch(`${BASE_URL}/api/health`);
    if (restartHealth.status !== 200) {
      throw new Error(`Restart health failed: ${restartHealth.status}`);
    }
    await stopProdServer(serverProc.proc);

    console.log(
      JSON.stringify(
        {
          smokePassed: true,
          compiledEntry: 'server/dist/index.js',
          hashedJs: jsMatch[0],
          hashedCss: cssMatch[0],
          firstLiveSeq: firstSeq,
          replayedCount: replayedSeqs.length,
          restartVerified: true,
          bundleSecretScanClean: true,
        },
        null,
        2,
      ),
    );
  } finally {
    if (!serverProc.proc.killed) {
      await stopProdServer(serverProc.proc);
    }
    await replset.stop();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
