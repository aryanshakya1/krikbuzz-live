# Krikbuzz Live

**Every ball. Every moment. Beyond the score.**

Krikbuzz Live is a real-time, AI-powered cricket match centre built with the MERN stack and TypeScript for Round 2 of the India AI Open.

## Current Status (Day 1 — December 22, 2026)

- [x] Day 0: Monorepo initialized, `/api/health`, `/api/status`, MongoDB Atlas, CI, docs
- [x] Day 1 (M1): JWT auth (`signup`, `login`, `me`), `fan`/`admin` RBAC, rate limiting, `seed:admin` script
- [x] Day 1 (M2): `Match` & `Ball` models, pure deterministic T20 scoring engine, serialized `demo` simulator (~2.5s/ball), Match & `/simulate` APIs
- [x] Day 1 Frontend: Live `demo` scoreboard & ball feed (temporary 2.5s TanStack Query polling; WebSockets on Day 2), Login, Signup, Admin controls, `/system-status`
- [x] Day 2 (M3 + M7): Native `ws` hub on `/ws`, race-safe ordered replay, heartbeat & backpressure, `/api/matches/:id/snapshot`, Recharts analytics, batting/bowling scorecards, 50-client WS load test (`max 10 ms` local latency, 0 missing/duplicates)
- [x] Day 3 (M4): Over Predictions (`0-5`, `6-10`, `11+`), server-side locking on first delivery (including wides/no-balls), idempotent settlement (`10/3/0` pts), persistent live leaderboard, and real-time `type: "leaderboard"` WS updates
- [x] Day 3 (Phase 3A + M5): Gemini AI integration (`gemini-3.5-flash-lite` / `gemini-3.1-flash-lite`), persistent purpose-isolated quota manager, real-time fan chat, 5-per-10s rate limiting, deterministic + AI moderation, LRU cache, and `type: "chat"` WS broadcast
- [x] Day 3 (Phase 3D): Deterministic factual ball-by-ball commentary engine (425 AI-authored templates, 0 runtime API calls, 0 DB storage overhead)
- [x] Day 3 (Phase 3E): Grounded Ask the Match AI assistant (`POST /api/matches/:id/ask`, whitelisted read-only tools, constrained Gemini Answer Plan + server-rendered facts, safe refusals, LRU cache, `5/60s` + `20/day` budgets)
- [x] Day 3 (Phase 3F): Gold AI Innings Summaries (`GET /api/matches/:id/innings/:innings/summary` + `POST .../generate`, 3 verified server-rendered highlights, historical cycle reconstruction, persistent `InningsSummary` cache, `3/60s` + `5/day` budgets)
- [ ] Day 4 (M6): Async AI commentary & deployment hardening
- [ ] Day 5: Full E2E/load tests, security review, production deployment

## Tech Stack

- **Frontend**: React 18, Vite, TypeScript, Tailwind CSS v4, Lucide React
- **Backend**: Node.js, Express, TypeScript, Mongoose, Zod, Helmet, CORS
- **Testing & Quality**: Vitest, Supertest, Testing Library, ESLint, Prettier, GitHub Actions

## Local Setup

### Prerequisites
- Node.js 24 LTS (`>=24.0.0 <25.0.0`, pinned in `.node-version`)
- npm >= 10
- Optional: MongoDB Atlas connection string (required in `NODE_ENV=production`)

### 1. Install dependencies
```bash
npm install
```

### 2. Configure environment variables
Copy the example files:
```bash
cp server/.env.example server/.env
cp client/.env.example client/.env
```
Edit `server/.env` and set `MONGODB_URI` if you have a MongoDB instance ready.

### 3. Seed an admin account (optional, for `/admin` and `POST /api/matches/demo/simulate`)
Set `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and `ADMIN_NAME` in `server/.env`, then run:
```bash
npm run seed:admin --workspace=server
```

### 4. Run development servers
Starts both backend (`http://localhost:4000`) and frontend (`http://localhost:5173` with `/api` proxy):
```bash
npm run dev
```

### 5. Run tests, lint, typecheck, and build
```bash
npm test
npm run lint
npm run typecheck
npm run build
```

### 6. Run 50-client WebSocket load test
```bash
npm run test:ws-load --workspace=server
```
Measured isolated local result (50 clients, 18 deliveries, 10 client disconnects + reconnects): **900/900** events delivered, **0** missing, **0** duplicates, **0** out-of-order, median **6 ms**, p95 **9 ms**, p99 **10 ms**, max **10 ms**. *(Note: local loopback load testing verifies hub fan-out and replay logic, not public internet latency.)*
```bash
npm test
npm run lint
npm run typecheck
npm run build
```

## Production Build & Single-Origin Deployment (Render + MongoDB Atlas M0)

Express serves the compiled React frontend (`client/dist`), `/api/*`, and `/ws` from a single origin on `0.0.0.0:$PORT`:

```bash
npm ci
npm run build
npm start   # runs: node server/dist/index.js
```

### Proposed Render Web Service Settings (`render.yaml`)
- **Service type**: Web Service (`numInstances: 1`, `plan: free`)
- **Branch**: `main`
- **Runtime**: Node.js (`24`, via `.node-version`)
- **Build command**: `npm ci && npm run build`
- **Start command**: `npm start`
- **Health check path**: `/api/health` (returns `{"status":"ok"}`)

### Admin Initialization in Production
- Public `/api/auth/signup` always assigns `role: "fan"`.
- Preferred: run `npm run seed:admin --workspace=server` with `MONGODB_URI`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME`.
- Free-tier fallback (no interactive shell): set `ADMIN_BOOTSTRAP_ON_STARTUP=true` temporarily alongside `ADMIN_EMAIL` / `ADMIN_PASSWORD`, restart once, then set `ADMIN_BOOTSTRAP_ON_STARTUP=false` again. Passwords are never logged.

### Free-Tier Operational Limitations
- Render Free Web Services sleep after ~15 minutes of inactivity and may restart periodically; cold starts pause the simulator until woken.
- MongoDB Atlas M0 (`512 MiB` logical limit) approaches capacity under High activity (`~510.51 MiB` over 39 days at `2500 ms`) and requires post-deployment storage monitoring.

## Voice-Based Ask the Match (Bonus Feature)
- Authenticated fans can click the microphone button in **Ask the Match** to dictate a question using native browser `SpeechRecognition` / `webkitSpeechRecognition` (`en-IN` default, `15 s` max session, `500`-char limit) and optionally listen to verified answers via `window.speechSynthesis`.
- **Privacy & Safety**: Microphone access is strictly user-initiated; transcripts populate the editable input and **never auto-submit**; raw audio is never recorded or sent to the backend. Browser speech recognition may use the browser vendor's online speech service, and unsupported browsers retain full typed-question support. Submitted voice transcripts follow the exact same authentication, rate limits, daily budgets, and Gemini quotas as typed questions.

## Offline PWA Scorecard
- **Installability**: Includes `/manifest.webmanifest`, original branded `192x192` / `512x512` / maskable PNG icons, and `beforeinstallprompt` / iOS installation guidance in the header.
- **First-Visit Requirement**: Fans must visit the Match Centre online at least once so the service worker (`sw.js`, production-only) caches the app shell and IndexedDB (`krikbuzz-offline-db`) stores the latest public match snapshot.
- **Offline Behavior**: When offline (including after a full page refresh or browser restart), the Match Centre displays the last synchronized scoreboard and batting/bowling scorecards under an amber `"You're offline — showing the last synchronized scorecard."` banner with `"Last synced: ..."`, while disabling network-dependent mutations (predictions, chat, Ask/voice, AI summary generation, admin simulation, login/signup).
- **Security & Storage Bounds**: Service worker excludes `/api/*`, `/ws`, `Authorization` requests, and mutations; IndexedDB stores only bounded public match snapshots (schema `v1`, max `3` matches, max `20` recent public balls per match) and never stores JWTs, passwords, predictions, or private AI/chat data. Browser storage retention and PWA installation support vary by browser/OS.

## Wicket Web Push Notifications
- **Setup**: Generate VAPID keys once (`npm run push:vapid --workspace=server`), set `PUSH_ENABLED=true`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` in `server/.env` (or Render Environment Variables). Leave `PUSH_ENABLED=false` to disable push gracefully.
- **User Opt-In**: Authenticated users click the **Bell** icon in the header and explicitly click **Enable Wicket Alerts** (never auto-prompted on load). Browser permissions, background delivery, and incognito restrictions vary by browser/OS.
- **Security & Non-Blocking Delivery**: Restricts subscription endpoints to HTTPS Chrome (`fcm.googleapis.com`) and Edge (`*.notify.windows.com`) push services, enforces per-user (`3`) and global (`25` default, configurable up to `500`) subscription caps, cleans up `404`/`410` expired endpoints, unsubscribes on logout, and dispatches asynchronously post-commit without blocking the `2500 ms` cricket simulator.

## Documentation

- [ARCHITECTURE.md](./ARCHITECTURE.md) — System design, data model, replay & scaling strategy, deployment feasibility
- [docs/REQUIREMENTS.md](./docs/REQUIREMENTS.md) — Competition requirements & 5-day roadmap
- [docs/API.md](./docs/API.md) — API contracts
- [docs/AI_USAGE.md](./docs/AI_USAGE.md) — AI development log
