<div align="center">
  <img src="./client/public/favicon.svg" alt="Krikbuzz Live logo" width="64" height="64" />
  <h1>Krikbuzz Live</h1>
  <p><strong>Every ball. Every moment. Beyond the score.</strong></p>
  <p>
    Real-time T20 cricket match centre built with React, TypeScript, Express, MongoDB Atlas,
    native WebSockets, and grounded Gemini AI — built for <strong>India AI Open Round 2</strong>.
  </p>
  <p>
    <a href="https://krikbuzz-live-6ih9.onrender.com"><strong>Live App</strong></a> ·
    <a href="https://github.com/aryanshakya1/krikbuzz-live"><strong>GitHub Repository</strong></a> ·
    <a href="./ARCHITECTURE.md"><strong>Architecture</strong></a> ·
    <a href="./docs/API.md"><strong>API Docs</strong></a> ·
    <a href="./docs/FEATURE_STATUS.md"><strong>Feature Status</strong></a>
  </p>
  <p>
    <a href="https://github.com/aryanshakya1/krikbuzz-live/actions">
      <img src="https://github.com/aryanshakya1/krikbuzz-live/actions/workflows/ci.yml/badge.svg" alt="CI Status" />
    </a>
  </p>
</div>

---

## Overview

**Krikbuzz Live** is a full-stack, mobile-first cricket broadcasting platform featuring an always-live simulated T20 match (`demo`) generating one delivery every **2.5 seconds** with automatic innings and match-cycle rotation, strict monotonic ball sequencing, ACID MongoDB persistence, ordered WebSocket replay, over predictions, AI-moderated fan chat, grounded match Q&A, innings summaries, and three bonus features (Offline PWA, Voice Q&A, and Wicket Push Notifications).

- **Live Deployment**: [https://krikbuzz-live-6ih9.onrender.com](https://krikbuzz-live-6ih9.onrender.com)
- **Source Code**: [https://github.com/aryanshakya1/krikbuzz-live](https://github.com/aryanshakya1/krikbuzz-live)
- **Infrastructure Budget**: **₹0** (Render Free Web Service + MongoDB Atlas M0 + Gemini free tier)

---

## Demo Access for Judges

Try the live application directly at **[https://krikbuzz-live-6ih9.onrender.com](https://krikbuzz-live-6ih9.onrender.com)** using the dedicated evaluation account below to explore authenticated features without registering:

| Field | Value |
|---|---|
| **Email** | `fan@example.com` |
| **Password** | `fan12345` |
| **Role** | `Fan` |

> **Prefer your own account?** Public signup (`/signup`) is open and always assigns the `fan` role. Because the demo account is shared, its prediction history, leaderboard entry, and daily AI usage quotas are shared across evaluators — creating an independent fan account is also recommended for clean testing.

### Available Authenticated Features

- **Over predictions and live leaderboard** (`0–5`, `6–10`, `11+` run buckets with server-side locking).
- **AI-moderated real-time fan chat** (rate-limited and fail-closed moderated).
- **Grounded Ask the Match** with verified source metadata.
- **Gemini-enhanced innings summaries** (on-demand three-highlight summaries persisted for all fans).
- **Voice-based Q&A and answer read-aloud** (browser-native speech recognition and synthesis).
- **Background wicket push notifications** (opt-in Web Push for Chrome/Edge).
- **Installable PWA and offline scorecard** (cached last synchronized state with clear offline indicators).

> **Security & Hosting Notes**: This demo account has restricted **fan-level** permissions only; all administrative operations remain protected. Because the app runs on **Render's free tier**, the initial request after inactivity may experience a brief cold-start delay while the service wakes up.

---

## Screenshots

### Live Match Centre

<p align="center">
  <img src="./docs/screenshots/desktop-midnight.png" alt="Krikbuzz Live Match Centre in the default Stadium Midnight theme showing live chase scoreboard, ball-by-ball commentary, over prediction panel, and leaderboard" width="100%" />
</p>

### Four Stadium Themes

<table>
  <tr>
    <td align="center" width="50%">
      <img src="./docs/screenshots/desktop-midnight.png" alt="Stadium Midnight theme — dark slate with emerald accents" width="100%" />
      <br /><strong>Stadium Midnight</strong> (Default Dark)
    </td>
    <td align="center" width="50%">
      <img src="./docs/screenshots/desktop-ivory.png" alt="Ivory Pavilion theme — crisp daytime light mode" width="100%" />
      <br /><strong>Ivory Pavilion</strong> (Daytime Light)
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="./docs/screenshots/desktop-arena.png" alt="Electric Arena theme — T20 floodlit indigo with sky and violet accents" width="100%" />
      <br /><strong>Electric Arena</strong> (Floodlit T20)
    </td>
    <td align="center" width="50%">
      <img src="./docs/screenshots/desktop-turf.png" alt="Royal Turf theme — deep outfield green with heritage gold accents" width="100%" />
      <br /><strong>Royal Turf</strong> (Outfield Heritage)
    </td>
  </tr>
</table>

<details>
  <summary><strong>Cricket Intelligence</strong> — Scorecard &amp; Match Analytics</summary>
  <br />
  <table>
    <tr>
      <td align="center" width="50%">
        <img src="./docs/screenshots/scorecard.png" alt="Batting and bowling scorecard with dismissals, strike rates, extras, and economy rates" width="100%" />
        <br /><strong>Batting &amp; Bowling Scorecard</strong>
      </td>
      <td align="center" width="50%">
        <img src="./docs/screenshots/analytics.png" alt="Match analytics showing boundary run share, highest-scoring over, runs per over, and cumulative progression charts" width="100%" />
        <br /><strong>Match Analytics</strong>
      </td>
    </tr>
  </table>
</details>

<details>
  <summary><strong>Interactive Fan Experience</strong> — Predictions, Fan Chat, Ask AI &amp; Innings Summary</summary>
  <br />
  <table>
    <tr>
      <td align="center" width="50%">
        <img src="./docs/screenshots/predictions-leaderboard.png" alt="Over prediction panel with 0-5, 6-10, and 11+ run buckets, live leaderboard, and innings snapshot" width="100%" />
        <br /><strong>Over Predictions &amp; Live Leaderboard</strong>
      </td>
      <td align="center" width="50%">
        <img src="./docs/screenshots/fan-chat.png" alt="AI-moderated real-time fan chat with message composer and moderation notice" width="100%" />
        <br /><strong>AI-Moderated Fan Chat</strong>
      </td>
    </tr>
    <tr>
      <td align="center" width="50%">
        <img src="./docs/screenshots/ask-ai.png" alt="Ask the Match panel showing Grounded Fallback answer with source tag, sequence metadata, Listen read-aloud button, and microphone voice control" width="100%" />
        <br /><strong>Ask the Match (Grounded Fallback + Voice Controls)</strong><br />
        <sub>Displays verified <em>Grounded Fallback</em> answering with source metadata (<code>Match</code>, <code>seq #4004</code>) and voice controls — not a runtime Gemini answer.</sub>
      </td>
      <td align="center" width="50%">
        <img src="./docs/screenshots/innings-summary.png" alt="Completed innings summary showing the Gemini Grounded badge and three verified match highlights" width="100%" />
        <br /><strong>Innings Summary (Gemini Grounded)</strong><br />
        <sub>Demonstrates successful on-demand <em>Gemini Grounded</em> highlight enhancement persisted for all fans.</sub>
      </td>
    </tr>
  </table>
</details>

<details>
  <summary><strong>Mobile &amp; Progressive Web App</strong> — Mobile UI, Installed PWA, Offline Scorecard &amp; Push Notification</summary>
  <br />
  <table>
    <tr>
      <td align="center" width="33%">
        <img src="./docs/screenshots/mobile-scoreboard.png" alt="Compact mobile scoreboard in Royal Turf theme showing team crests, chase progress, and recent deliveries" width="100%" />
        <br /><strong>Mobile Scoreboard</strong>
      </td>
      <td align="center" width="33%">
        <img src="./docs/screenshots/installed-pwa.png" alt="Krikbuzz Live running as an installed standalone desktop PWA window with live match streaming" width="100%" />
        <br /><strong>Installed Standalone PWA</strong><br />
        <sub>Demonstrates standalone app installation while online.</sub>
      </td>
      <td align="center" width="33%">
        <img src="./docs/screenshots/offline-pwa.png" alt="Offline cached scorecard showing amber offline banner, last synchronized timestamp, and disabled predictions" width="100%" />
        <br /><strong>Offline Cached Scorecard</strong><br />
        <sub>Shows cached scorecard access, last-synced timestamp, and disabled predictions.</sub>
      </td>
    </tr>
    <tr>
      <td align="center" colspan="3">
        <img src="./docs/screenshots/wicket-notification.png" alt="Native Google Chrome OS push notification alerting a wicket for T. David on krikbuzz-live-6ih9.onrender.com" width="420" />
        <br /><strong>Native Wicket Push Notification</strong><br />
        <sub>Genuine Chrome browser notification delivered from the deployed production app.</sub>
      </td>
    </tr>
  </table>
</details>

<details>
  <summary><strong>Additional Evidence</strong> — Automatic Deterministic Innings Summary</summary>
  <br />
  <p align="center">
    <img src="./docs/screenshots/deterministic-summary.png" alt="Completed innings summary showing Deterministic Summary badge, three verified highlights, and Generate AI Summary button" width="80%" />
    <br /><strong>Deterministic Innings Summary</strong><br />
    <sub>Automatic three-highlight summary generated from authoritative match data without requiring runtime LLM quota, with the on-demand <em>Generate AI Summary</em> action.</sub>
  </p>
</details>

---

## Technology Stack

| Layer | Technologies |
|---|---|
| **Frontend** | React 18, TypeScript, Vite 5, Tailwind CSS v4, TanStack Query, React Router 7, Recharts, Lucide React |
| **Backend** | Node.js 24 LTS, Express 4, TypeScript, Mongoose 9, native `ws` WebSockets, Zod 4, Helmet, `bcryptjs`, `jsonwebtoken`, `web-push` |
| **Database** | MongoDB Atlas M0 (replica set ACID transactions; standalone fallback with replay recovery) |
| **AI** | Google Gemini API (`@google/genai`: `gemini-3.5-flash-lite` primary Q&A/summary, `gemini-3.1-flash-lite` primary moderation & fallback) |
| **Testing & CI** | Vitest, Supertest, React Testing Library, `mongodb-memory-server`, ESLint 9, GitHub Actions |

---

## Key Features

- **Four Accessible Stadium Themes** (zero flash via CSP-safe `/theme-init.js`, persisted in `localStorage`, live switching without WebSocket reconnection):
  - **Stadium Midnight** (default dark slate & emerald)
  - **Ivory Pavilion** (crisp daytime editorial light mode)
  - **Electric Arena** (T20 floodlit indigo & sky/violet)
  - **Royal Turf** (deep outfield green & heritage gold, WCAG AA+ verified)
- **Original Broadcast Identity**: Custom Broadcast Ball SVG logo, favicon, regenerated `192`/`512`/maskable PNG icons, and original SVG crests for **Mumbai Mavericks (MUM)** and **Bengaluru Blazers (BLR)**.
- **Always-Live T20 Simulation (`demo`)**: Processing-aware `2500 ms` scheduler, deterministic cricket rules (wides, no-balls, free hits, run-outs, LBW, bowled, caught), compact v2 BSON storage (~54% smaller than legacy v1), strictly increasing global `seq`, and automatic restart recovery.
- **Native WebSockets & Ordered Replay**: Single-origin `/ws?matchId=demo&since=seq` with live buffering during historical replay, heartbeat monitoring, backpressure limits, and gap-free recovery. Verified with **50 concurrent clients / 900/900 deliveries / 10/10 reconnects**.
- **Over Predictions & Live Leaderboard**: Server-authoritative bucket predictions (`0-5`, `6-10`, `11+`), mutex-serialized locking before ball 1 of an over (including upcoming Over 1 during breaks), compound unique index, idempotent settlement (`10` exact / `3` adjacent / `0` otherwise), real-time leaderboard broadcasts, and guest bucket preview.
- **AI-Moderated Fan Chat**: Authenticated `fan` posting, `5` messages / `10 s` sliding-window rate limit (`429`), deterministic prompt-injection/safety filter + fail-closed Gemini moderation (`422` rejected / `503` unavailable), persistent per-user daily budget, and bounded caching.
- **Grounded Ask the Match AI**: Read-only match-data retrieval tools (`10` whitelisted tools), Gemini intent classification and constrained answer planning, server-owned factual rendering (zero invented stats), snapshot-aware caching, and deadline-bounded fallback.
- **Ball-by-Ball Commentary**: **425** genuinely distinct AI-authored deterministic templates rendered at zero runtime LLM cost and zero extra Ball storage, with natural cricket grammar and non-attribution of run-outs to bowlers.
- **Innings Summaries**: Automatic deterministic three-highlight summaries for every completed innings, with persistent on-demand **Gemini AI** enhancement.
- **Bonus 1 — Offline PWA Scorecard**: Installable web app (`manifest.webmanifest`), build-generated service worker precaching (`sw.js`), bounded public IndexedDB snapshot store (`v1`, max 3 matches, max 20 recent balls), clear `CACHED · OFFLINE` indicators, and safe reconnect recovery.
- **Bonus 2 — Voice-Based Ask the Match**: Native browser `SpeechRecognition` (`en-IN` default, editable transcript, never auto-submits) and optional `speechSynthesis` read-aloud.
- **Bonus 3 — Wicket Push Notifications**: Genuine background Web Push (`web-push` + VAPID), SSRF-hardened endpoint validation (Chrome FCM & Edge WNS only), atomic subscription limits (`3`/user, `25` global default), conditional `404`/`410` cleanup, non-blocking post-commit dispatch, and logout cleanup.

---

## Architecture Overview

Express serves the compiled React SPA (`client/dist`), REST API (`/api/*`), native WebSocket endpoint (`/ws`), and a single authoritative `MatchSimulator` from one origin on `0.0.0.0:$PORT`.

See [ARCHITECTURE.md](./ARCHITECTURE.md) for all **9 Mermaid diagrams**, MongoDB schema/index details, storage capacity projections, and the **Scaling to 100,000 Concurrent Fans** design section.

---

## Local Setup (Windows, macOS & Linux)

### Prerequisites
- **Node.js 24 LTS** (`>=24.0.0 <25.0.0`, see `.node-version`)
- **npm** (bundled with Node.js 24)
- **MongoDB** (use an isolated local instance or dedicated free **MongoDB Atlas M0** cluster — never point local dev/tests at the production database)

### Installation

```bash
git clone https://github.com/aryanshakya1/krikbuzz-live.git
cd krikbuzz-live
npm ci
```

### Environment Configuration

Copy `server/.env.example` to `server/.env` (never commit `.env`):

- **macOS / Linux**:
  ```bash
  cp server/.env.example server/.env
  ```
- **Windows (PowerShell)**:
  ```powershell
  Copy-Item server\.env.example server\.env
  ```

Minimum local values in `server/.env`:

```env
PORT=4000
NODE_ENV=development
CLIENT_ORIGIN=http://localhost:5173
MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>/krikbuzz-dev?retryWrites=true&w=majority
JWT_SECRET=replace-with-32-plus-char-random-secret
SIMULATOR_ENABLED=true
SIMULATOR_INTERVAL_MS=2500
AI_ENABLED=false
PUSH_ENABLED=false
```

Optional client overrides (`client/.env.example`): leave `VITE_API_BASE_URL` and `VITE_WS_URL` empty for same-origin / Vite proxy operation.

### Running Locally

```bash
# Development (starts Express + Vite proxy on http://localhost:5173)
npm run dev

# Single-origin production build locally (serves UI, /api/*, and /ws on PORT)
npm run build
npm start
```

---

## Accounts & Roles

- **Fan Registration (Public)**: Create any test fan account via `/signup` or `POST /api/auth/signup`. Public signup **always** assigns `role: "fan"` and ignores client-supplied roles.
- **Admin Initialization (Privileged)**: Never expose admin credentials in source code or documentation. Seed an admin account safely with:
  ```bash
  npm run seed:admin --workspace=server
  ```
  Requires `MONGODB_URI`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and `ADMIN_NAME` in `server/.env`. For free-tier hosting without an interactive shell, see [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md).
- **Demo Accounts**: No hardcoded demo passwords are shipped. Judges can register a fresh fan account instantly via `/signup`.

---

## Testing & Verification Commands

All automated tests run against isolated ephemeral `MongoMemoryServer` / `MongoMemoryReplSet` databases and mocked AI/push providers:

```bash
npm run lint                                # ESLint across workspaces
npm run typecheck                           # Strict TypeScript check (server + client)
npm test                                    # Full suite (157/157: 103 server + 54 client)
npm run build                               # Production builds (server/dist + client/dist)
npm audit --omit=dev                        # Production dependency audit (0 vulnerabilities)
npm run smoke:prod --workspace=server       # Compiled single-origin production smoke test
npm run test:ws-load --workspace=server     # 50-client / 900-event WebSocket load benchmark
```

---

## Deployment

Deployed as a single **Render Free Web Service** (`numInstances: 1`, `plan: free`, `region: singapore`) configured in [render.yaml](./render.yaml). See [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md) for complete setup, rollback, monitoring, and operational procedures.

---

## Known Limitations

- **Per-ball commentary**: Uses **425** deterministic AI-authored templates rather than calling a live LLM on every 2.5 s delivery (keeping Gemini free-tier quota available for moderation, Q&A, and innings summaries).
- **Innings summaries**: Generated automatically in deterministic mode, with **on-demand** persistent Gemini enhancement.
- **Redis horizontal scaling (Gold G1)**: Intentionally omitted to stay strictly within the ₹0 free-tier budget (running two 24/7 Render Free services exceeds Render's 750-hour/month workspace pool, and `>1.08M` monthly ball events exceed Upstash Free's 500k command limit).
- **Free-tier uptime**: Render Free services sleep after ~15 minutes of inactivity and may restart periodically; cold starts pause simulation until woken.
- **Storage monitoring**: At `2500 ms` cadence over 39 days, total Atlas M0 logical storage approaches `512 MiB` under sustained high chat/prediction activity (`~352.20 MiB` Balls only).

---

## Documentation

- [ARCHITECTURE.md](./ARCHITECTURE.md) — System design, 9 Mermaid diagrams, schemas, storage, and scaling to 100k fans
- [docs/API.md](./docs/API.md) — Complete REST & native WebSocket contracts
- [docs/FEATURE_STATUS.md](./docs/FEATURE_STATUS.md) — Competition scoring & honest feature status matrix
- [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md) — Render & MongoDB Atlas deployment and operations guide
- [docs/AI_USAGE.md](./docs/AI_USAGE.md) — Honest AI usage and development session log
- [docs/REQUIREMENTS.md](./docs/REQUIREMENTS.md) — Original competition requirements and 5-day schedule
