import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

function collectDistFiles(dir: string, baseDir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectDistFiles(fullPath, baseDir));
    } else if (entry.isFile()) {
      const rel = `/${path.relative(baseDir, fullPath).replace(/\\/g, '/')}`;
      if (rel !== '/sw.js' && !rel.endsWith('.map')) {
        results.push(rel);
      }
    }
  }
  return results.sort();
}

function krikbuzzPwaPrecachePlugin(): Plugin {
  let outDir = 'dist';
  return {
    name: 'krikbuzz-pwa-precache',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const swPath = path.join(outDir, 'sw.js');
      if (!fs.existsSync(swPath)) {
        return;
      }
      const files = collectDistFiles(outDir, outDir);
      const precacheUrls = Array.from(new Set(['/', ...files]));
      const hasher = crypto.createHash('sha256');
      for (const rel of files) {
        hasher.update(rel);
        hasher.update(fs.readFileSync(path.join(outDir, rel.slice(1))));
      }
      const versionHash = hasher.digest('hex').slice(0, 12);

      let swSource = fs.readFileSync(swPath, 'utf8');
      swSource = swSource
        .replaceAll('__KRIKBUZZ_CACHE_VERSION__', versionHash)
        .replaceAll('__KRIKBUZZ_PRECACHE_URLS__', JSON.stringify(precacheUrls));
      fs.writeFileSync(swPath, swSource, 'utf8');
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), krikbuzzPwaPrecachePlugin()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:4000',
        changeOrigin: true,
      },
      '/ws': {
        target: 'ws://localhost:4000',
        ws: true,
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./tests/setup.ts'],
    include: ['tests/**/*.test.{ts,tsx}'],
  },
});
