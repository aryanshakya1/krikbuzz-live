# Krikbuzz Live — Deployment & Operations Guide

## 1. Production Topology

Krikbuzz Live deploys as a **single-origin Render Free Web Service** (`numInstances: 1`, `plan: free`, `region: singapore`) backed by **MongoDB Atlas M0** and the **Google Gemini free tier** — strictly **₹0/month**.

- **Production URL**: `https://krikbuzz-live-6ih9.onrender.com`
- **Blueprint Config**: [render.yaml](../render.yaml)
- **Single-Origin Routing**: Express serves compiled React static assets (`client/dist`), REST API (`/api/*`), and native WebSockets (`/ws`) from `0.0.0.0:$PORT`.

---

## 2. Build, Runtime & Health Configuration

| Setting | Value |
|---|---|
| **Runtime** | Node.js **24 LTS** (`.node-version`: `24`, `engines.node`: `>=24.0.0 <25.0.0`) |
| **Branch** | `main` |
| **Build Command** | `npm ci && npm run build` |
| **Start Command** | `npm start` (runs `node server/dist/index.js`) |
| **Health Check Path** | `/api/health` (returns exact `{"status":"ok"}`) |
| **Instances** | `1` (required for single-writer `MatchSimulator`) |

---

## 3. MongoDB Atlas M0 Setup

1. Create a free **M0** cluster (512 MiB storage limit, replica set enabled for ACID transactions).
2. Create a least-privilege database user and configure Network Access appropriately for Render outbound connections.
3. Obtain the `mongodb+srv://` connection string and set `MONGODB_URI` in Render Environment Variables (never commit to Git).
4. **Never** run local tests or development servers against the production `MONGODB_URI`.

---

## 4. Environment Variables (Render Dashboard)

| Variable | Required in Prod | Default | Notes |
|---|---|---|---|
| `NODE_ENV` | Yes | `production` | Enables static serving, strict CSP, `trust proxy = 1` |
| `MONGODB_URI` | Yes | — | Atlas M0 `mongodb+srv://` URI (secret) |
| `JWT_SECRET` | Yes | — | Random secret, **≥32 characters** (secret) |
| `CLIENT_ORIGIN` | Yes | — | Exact production origin (`https://krikbuzz-live-6ih9.onrender.com`) |
| `SIMULATOR_ENABLED` | Yes | `true` | Must be `true` on **exactly one** instance |
| `SIMULATOR_INTERVAL_MS` | No | `2500` | Must be `500–3000` ms |
| `AI_ENABLED` | No | `true` | Set `false` to disable live Gemini calls cleanly |
| `GEMINI_API_KEY` | When `AI_ENABLED=true` | — | Backend-only Gemini API key (secret) |
| `GEMINI_DECISIONS_API_ENABLED` | No | `false` | Keep `false` (model unavailable on current free-tier key) |
| `PUSH_ENABLED` | No | `false` | Set `true` only after generating VAPID keys |
| `VAPID_PUBLIC_KEY` | When `PUSH_ENABLED=true` | — | Generated via `npm run push:vapid --workspace=server` |
| `VAPID_PRIVATE_KEY` | When `PUSH_ENABLED=true` | — | Secret — never expose to client or logs |
| `VAPID_SUBJECT` | When `PUSH_ENABLED=true` | — | `mailto:` or `https://` contact |
| `PUSH_MAX_TOTAL_SUBSCRIPTIONS` | No | `25` | Conservative zero-cost default (max `500`) |
| `ADMIN_BOOTSTRAP_ON_STARTUP` | No | `false` | Keep `false` after initial admin seeding |

See [server/.env.example](../server/.env.example) for the complete list with safe placeholders.

---

## 5. Safe Admin Initialization

- Public `/api/auth/signup` **always** assigns `role: "fan"`.
- **With shell access**: Run `npm run seed:admin --workspace=server` with `MONGODB_URI`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and `ADMIN_NAME`.
- **Render Free (no shell)**: Temporarily set `ADMIN_BOOTSTRAP_ON_STARTUP=true`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and `ADMIN_NAME` -> restart/redeploy once -> immediately set `ADMIN_BOOTSTRAP_ON_STARTUP=false` again. Existing fan accounts are **never** silently promoted, existing admin passwords are **never** overwritten on restart, and passwords are never logged.

---

## 6. Deployment & Rollback Procedure

### Manual Deployment
1. Verify locally: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, `npm audit --omit=dev`.
2. Push to `main` (GitHub Actions CI runs automatically).
3. Render automatically builds and deploys `main` (or trigger **Manual Deploy → Deploy latest commit**).
4. Verify `/api/health` returns `{"status":"ok"}` and `/api/status` reports `"database": "connected"`.

### Rollback
1. Open Render Dashboard → **Events / Deploys**.
2. Select the last known green deploy and click **Rollback to this deploy**.
3. Confirm `/api/health`, `/api/status`, live WebSocket delivery, and scoreboard state recover cleanly.

---

## 7. Operational Monitoring & Recovery

- **Service Worker Updates**: `sw.js` and `manifest.webmanifest` are served with `Cache-Control: no-cache, must-revalidate`. Hashed `/assets/*` bundles use `immutable` caching. Users receive a safe in-app **Update** prompt that sends `SKIP_WAITING` and reloads cleanly without breaking active tabs.
- **Storage Monitoring (Atlas M0 — 512 MiB)**: Check MongoDB Atlas Metrics weekly. At `2500 ms` cadence over 39 days (`~1,347,840` deliveries), compact `Ball` documents + indexes consume `~352.20 MiB`; under sustained high chat/prediction activity total logical storage can approach `~510.51 MiB`.
- **Gemini Quota Monitoring**: Monitor Google AI Studio dashboard and MongoDB daily quota counters. Operational caps remain conservatively below free-tier limits (`12 RPM / 200k TPM / 450 RPD` per Flash Lite model).
- **Simulator Restart Recovery**: On every startup, `matchSimulator.ensureMatchInitialized()` replays any unapplied `Ball` rows (`seq > match.lastSeq`) before starting the single timer, preserving strictly monotonic sequences.
- **WebSocket Recovery**: Clients automatically reconnect with exponential backoff via `/ws?matchId=demo&since=<lastSeq>`, recovering every missed committed delivery from MongoDB.
- **Graceful Shutdown**: On `SIGTERM`/`SIGINT`, Express stops accepting new connections → stops simulator ticks → drains `WicketPushDispatcher` (`3000 ms`) → closes WebSocket hub (`1001`) → closes HTTP server → disconnects MongoDB within a `10,000 ms` bounded timeout.

---

## 8. Free-Tier Limitations

- **Continuous uptime is not guaranteed** on free-tier hosting. Render Free Web Services share a **750-hour/month workspace pool** (`~744 hrs` for 1 service in a 31-day month), sleep after ~15 minutes of inactivity, and experience ~1 minute cold starts.
- While asleep, the in-process match simulator pauses; it resumes cleanly from the last committed MongoDB sequence when woken.
- MongoDB Atlas M0 provides `512 MiB` logical storage with no paid backup/scaling SLA.
