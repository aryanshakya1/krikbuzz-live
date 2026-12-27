# Krikbuzz Live — System Architecture

## 1. System Architecture Diagram

```mermaid
flowchart LR
  Client["React Frontend<br/>(MatchHeroCard, Scorecard, Analytics)"]
  Snap["REST Snapshot<br/>GET /api/matches/:id/snapshot"]
  WS["Native WebSocket<br/>WS /ws?matchId=demo&since=seq"]
  Hub["WebSocketHub<br/>(ws, replay buffer, heartbeat, backpressure)"]
  Emitter["Committed Event Emitter<br/>(onBallCommitted / onPhaseChanged)"]
  Sim["MatchSimulator<br/>(Serialized ~2.5s loop)"]
  Engine["Pure Cricket Scoring Engine<br/>(applyDelivery / advanceMatchPhase)"]
  DB[("MongoDB Atlas<br/>Transactional Persistence")]

  Client --> Snap
  Client <--> WS
  WS <--> Hub
  Emitter --> Hub
  Sim --> Emitter
  Sim --> Engine
  Sim -->|"session.withTransaction()"| DB
  Hub -->|"Cursor replay (seq after since, up to H)"| DB
  Snap -->|"Current-cycle snapshot"| DB
```

## 2. Modular Monolith Structure

`server/src/app.ts` builds the Express app without binding a port or starting the simulator, allowing Supertest integration tests to run deterministically. `server/src/index.ts` handles database connection, HTTP/WS server binding, simulator startup, and graceful shutdown.

Planned backend modules:
- `config/` — Zod-validated env vars, Mongoose connection
- `models/` — `User`, `Match`, `Ball`, `Prediction`, `ChatMessage`, `Leaderboard`, `AIJob`, `InningsSummary`
- `services/` — Auth, Match, Cricket Scoring Engine (pure/deterministic), Prediction, Leaderboard, Chat, Grounded Q&A
- `simulator/` — Non-overlapping tick loop persisting deliveries before broadcasting
- `websocket/` — Native `ws` hub, heartbeat, backpressure, ordered replay
- `ai/` — Provider abstraction (Groq/Gemini), commentary queue, moderation, intent classifier

## 3. Data Model & Mandatory Unique Indexes

| Collection | Key Fields | Mandatory Unique / Critical Indexes |
| --- | --- | --- |
| `Users` | `name`, `email`, `passwordHash`, `role` (`fan` \| `admin`), timestamps | Unique: `{ email: 1 }` |
| `Matches` | `matchId` (`demo`), `teams`, `currentInnings`, `score`, `legalBalls`, `wickets`, `currentCycle`, `lastSeq`, `status` | Unique: `{ matchId: 1 }` |
| `Balls` | `matchId`, `cycle`, `seq`, `innings`, `over`, `deliveryNumber`, `batter`, `bowler`, `battingRuns`, `extras`, `isLegal`, `wicket`, `scoreSnapshot`, `commentary` | Unique: `{ matchId: 1, seq: 1 }` |
| `Predictions` | `userId`, `matchId`, `cycle`, `innings`, `over`, `bucket`, `points`, `settled` | Unique: `{ matchId: 1, cycle: 1, innings: 1, over: 1, userId: 1 }` |
| `ChatMessages` | `matchId`, `userId`, `text`, `moderationStatus`, timestamps | Index: `{ matchId: 1, createdAt: -1 }` |
| `Leaderboards` | `matchId`, `userId`, `points`, `correctPredictions`, `totalPredictions` | Unique: `{ matchId: 1, userId: 1 }` |
| `AIJobs` | `matchId`, `seq`, `status`, `retryCount`, `nextRetryAt` | Unique: `{ matchId: 1, seq: 1 }` |
| `InningsSummaries` | `matchId`, `cycle`, `innings`, `highlights` | Unique: `{ matchId: 1, cycle: 1, innings: 1 }` |

## 4. WebSocket Lifecycle & Ordered Replay Algorithm

To guarantee **zero gaps and zero duplicates** when a fan reconnects via `WS /ws?matchId=demo&since=<seq>`:

1. **Buffer-before-subscribe**: On connection, register the socket in a `replaying` state with a per-connection `liveBuffer: BallEvent[]`.
2. **Subscribe to live hub** immediately so no balls emitted during the DB query are missed. Any live ball arriving while `replaying === true` is pushed to `liveBuffer` instead of sent directly.
3. **Query MongoDB**: Fetch `Balls.find({ matchId, seq: { $gt: since } }).sort({ seq: 1 })`.
4. **Flush replay**: Send each historical ball in ascending `seq` order, tracking `lastSentSeq`.
5. **Drain buffer**: Filter `liveBuffer` for `ball.seq > lastSentSeq`, sort ascending, send, and update `lastSentSeq`.
6. **Switch to live**: Set `replaying = false` and clear `liveBuffer`. Subsequent broadcasts check `ball.seq > client.lastSentSeq` before sending.
7. **Persist-before-broadcast**: The simulator always commits the `Ball` document to MongoDB before emitting to the WebSocket hub, so any reconnecting client can always recover it.

## 5. Prediction Concurrency & Idempotent Settlement

- **Duplicate prevention**: Compound unique index `{ matchId, cycle, innings, over, userId }` rejects concurrent duplicate submissions at the database layer (mapped to HTTP 409).
- **Server-side locking**: Prediction submission checks the live `Match` state; once the first ball of `(cycle, innings, over)` has been recorded, the server rejects with HTTP 409/400.
- **Idempotent settlement**: When an over completes, settlement runs inside a MongoDB update/transaction filtering `{ settled: false }` (or `findOneAndUpdate` with `settled: false -> true`) before incrementing `Leaderboards` points, ensuring re-runs never double-credit points.

## 6. AI Grounding Strategy (Zero Hallucinated Stats)

- **Ask the Match**: Uses a strict two-step pipeline:
  1. **Intent classification + prompt-injection guard**: Maps the user's question to a fixed enum of supported intents (`TOP_SCORER`, `CURRENT_RUN_RATE`, `MOST_SIXES`, `WICKETS_FALLEN`, `LAST_FIVE_OVERS_RUNS`, `BEST_BOWLER`, `CURRENT_SCORE`, `UNSUPPORTED`).
  2. **Deterministic MongoDB aggregation**: Executes predefined, parameterized queries against `Matches` and `Balls`. The LLM **never** writes database queries or computes numbers. Verified facts are formatted into the final answer (with a deterministic template fallback if the AI provider fails).
- **Ball Commentary**: Runs asynchronously via `AIJobs` after the ball is persisted and broadcast. Uses only the ball's structured fields and clearly flags `source: "ai" | "fallback"`.

## 7. Scalability to 100,000 Concurrent Fans

**What breaks first at 100,000 concurrent fans?**
1. **Single-process Node.js event loop & socket memory**: 100k TLS/WebSocket connections on one Node instance (~50–100 KB/socket = 5–10 GB RAM, plus `JSON.stringify` and per-socket syscall overhead per ball) exhausts memory, file descriptors (`ulimit`), and single-core CPU during broadcast fan-out.
2. **Thundering herd on reconnect**: If 100k clients drop and reconnect simultaneously, 100k uncached `since=seq` MongoDB queries will saturate Atlas connections and IOPS.

**Mitigation path**:
- Pre-serialize each ball payload once per broadcast (`const frame = JSON.stringify(msg)`).
- Scale WebSocket gateways horizontally behind an L7 load balancer using **Redis Pub/Sub** for live fan-out.
- Cache recent balls (e.g., last 300 deliveries) in Redis/in-memory ring buffer so 99% of reconnect replays avoid hitting MongoDB.
- Run the simulator as a **single elected leader** (MongoDB lease lock or dedicated worker) so scaling WS nodes never duplicates deliveries.

## 8. Free Deployment Feasibility Investigation (Dec 21, 2026)

### Requirements Check
The competition requires:
1. An **always-live** simulator generating a ball every ~2.5s continuously until Jan 31, 2027.
2. **Native WebSocket (`/ws`)** and **REST (`/api`)** reachable through the public URL.
3. Free-tier services without paid dependencies.

### Platform Evaluation & Intended Deployment
- **Intended Production Architecture (Single-Origin Render Web Service)**:
  - **One Render Web Service**: Express serves the built React production bundle (`client/dist`) and hosts same-origin REST (`/api/*`) and native WebSocket (`/ws`) endpoints over HTTPS/WSS. No separate Vercel frontend is used unless explicitly approved.
  - **Database**: MongoDB Atlas M0 (`512 MiB` / `536,870,912 bytes`).
  - **AI**: Existing Google Gemini free-tier API (`gemini-3.5-flash-lite` / `gemini-3.1-flash-lite`).
  - **Serverless (Vercel/Netlify Functions) -> NOT VIABLE**: Serverless functions sleep/terminate between requests and cannot run a continuous simulator loop or hold persistent `ws` connections.
  - **Render Free Caveat**: Render Free Web Services spin down after 15 minutes of inactivity, which pauses the simulator unless kept warm or upgraded to an always-on instance.
- **Database — MongoDB Atlas (M0 Free Tier, 512 MB)**:
  - *Storage math*: At 1 ball every 2.5s = 34,560 balls/day. Across ~41 days (Dec 21 – Jan 31) = ~1.42 million balls. At ~500 bytes/ball document + indexes, that is ~700–900 MB, which **exceeds 512 MB** if every cycle's raw balls are kept forever!
  - *Mitigation*: Keep `seq` monotonically increasing, store compact ball documents, and archive/prune *old completed match cycles* only if storage approaches 400 MB while keeping the active cycle and recent cycles intact for replay (or document the 512 MB Atlas M0 limit and cycle retention window).
- **AI Quotas — Groq & Gemini Free Tiers**:
  - **Groq Free Tier**: ~30 requests/min (14,400 RPD on Llama 3.1 8B). At 1 ball / 2.5s (24 balls/min), single-ball calls would hit rate limits. **Solution**: Batch 3–5 balls per commentary request or use deterministic fallback when rate-limited, keeping Ask the Match and Moderation prioritized.
  - **Gemini Free Tier (AI Studio)**: ~15 RPM (1,500 RPD on Flash). Best used with batching or as a secondary provider alongside Groq.

## 9. Day 1 Implementation Details (Auth, Cricket Engine & Persistent Simulator)

### Authentication & Client Token Strategy
- **Server**: `bcryptjs` (10 rounds) + `jsonwebtoken` (`JWT_EXPIRES_IN=7d`) + `express-rate-limit` on `/api/auth/signup` and `/api/auth/login`. Public signup always assigns `role: "fan"`. Admin accounts are provisioned solely via `npm run seed:admin --workspace=server` using environment variables.
- **Client**: JWT is stored in `localStorage` (`krikbuzz_auth_token`) and sent via `Authorization: Bearer <token>` to satisfy the non-negotiable Bearer token API contract. On load, `AuthProvider` validates the token against `GET /api/auth/me` and clears it on 401/logout.

### Cricket Scoring Rules & Intentional Simplifications
- **Format**: T20 (2 innings, 11 players per team, max 120 legal balls or 10 wickets per innings).
- **Overs & Run Rate**: `overs` formats `Math.floor(legalBalls / 6) + "." + (legalBalls % 6)` (e.g., `86` -> `"14.2"`). Run rate uses `legalBalls / 6` with a `0`-ball guard.
- **Extras**:
  - `wide`: `+1` extra, `isLegal: false` (does not increment `legalBalls` or batter `balls`), no wickets supported on wides.
  - `no_ball`: `+1` extra + `battingRuns`, `isLegal: false`, triggers `freeHit = true` until the next legal delivery. Only `run_out` is valid on no-balls or free hits; bowler dismissals are suppressed on free hits.
- **Strike Rotation**: Rotates on odd `battingRuns` (`1`, `3`) and on legal over completion (`legalBalls % 6 === 0`), never on penalty extras alone.
- **Cycle Transitions**: `innings_break` (after Innings 1) and `completed` (after Innings 2) remain visible for one simulator tick before `advanceMatchPhase()` starts Innings 2 or Cycle `N + 1`, preserving `lastSeq` monotonically.

### Serialized Simulator & BSON Storage Estimate
- **Serialization**: `MatchSimulator` uses recursive `setTimeout` (never overlapping `setInterval`) plus a per-`matchId` promise queue (`inFlightByMatch`) so timer ticks and `POST /api/matches/:id/simulate` never race.
- **Persistence-before-publication**: `executeStep()` uses a Mongoose transaction (`session.withTransaction`) to persist `Ball` and update `Match` atomically on MongoDB Atlas replica sets (verified via `MongoMemoryReplSet` integration tests covering atomic commit and rollback), with a standalone fallback triggered *only* on MongoDB unsupported-transaction errors (code `20` / `IllegalOperation`). Only after persistence succeeds does `emitter.emit('ball', ...)` fire. On startup, `ensureMatchInitialized()` runs before `server.listen()` and replays any unapplied `Ball` records (`seq > Match.lastSeq`) through `applyDelivery()`, while `getBallsSince()` filters `seq <= match.lastSeq` so unapplied deliveries are never exposed as committed.
- **Single-Simulator Enforcement on Horizontal Scale**: When scaling to 2+ backend instances (Day 2/Good-to-have), only the instance holding a MongoDB TTL lease document (`SimulatorLocks` with `leaseExpiresAt`) or a dedicated worker process runs `MatchSimulator.start()`, while all instances serve REST and subscribe to Redis Pub/Sub.
- **BSON Storage & Bandwidth Audit (Measured Dec 22–23, 2026)**:
  - **Compact v2 Storage Format (Phase 3A)**: `Ball` documents are stored in a lossless versioned format (`v: 2`, `versionKey: false`) using short BSON keys (`dn, bt, bw, r, sr, sw, sb, ex, et, fh, wk, wo, tg`), omitting default values (`extraType: 'none'`, `extras: 0`, `isFreeHit: false`, `!isWicket`, `target: null`, `playerOut === batter`), and recomputing deterministic derived fields (`overs`, `runRate`, `requiredRunRate`, `isLegal`) in `serializeBall()`. Legacy v1 documents remain readable seamlessly because `matchId`, `seq`, `cycle`, `innings`, and `over` preserve their field names and both indexes (`{ matchId: 1, seq: 1 }` and `{ matchId: 1, cycle: 1, innings: 1, over: 1 }`).
  - **Before vs. After Measured `Ball` BSON Sizes (equivalent 500-ball benchmark, identical seeded deliveries)**:
    - Baseline v1: `min 398 B`, `avg 410.3 B`, `p95 420 B`, `max 449 B` (by type avg: dot/run `409.1 B`, boundary `409.8 B`, wide `409.2 B`, no-ball `413.4 B`, wicket `436.3 B`).
    - Compact v2: `min 182 B`, `avg 189.2 B`, `p95 199 B`, `max 205 B` (exact 500/500 deterministic round-trip match) — a **53.9% reduction** in BSON document size.
    - Measured WiredTiger index allocation at 500 docs: `12,288 B` total across `_id_`, `matchId_1_seq_1`, and `matchId_1_cycle_1_innings_1_over_1` (`4,096 B` minimum block each; estimated steady-state ~85 B/ball across all 3 B-tree indexes -> **274 B/ball** logical Ball + Index footprint).
  - **Simulator Timing & Interval**: `SIMULATOR_INTERVAL_MS` defaults to `2500 ms` and is Zod-validated to `[500, 3000]` ms. Local `MongoMemoryServer` `stepMatch()` DB write + engine overhead measured `18.43 ms` median (`23.82 ms` p95, `62.05 ms` max). Configuring `SIMULATOR_INTERVAL_MS=2900` provides ~100 ms margin for DB overhead, though production MongoDB Atlas network latency and Node.js event-loop delays must be measured separately rather than assuming a strict 3.0s guarantee from local measurements.
  - **Atlas M0 (512 MB) Logical Capacity Projections (`1 MB = 1,000,000 bytes`, excluding WiredTiger compression)**:
    - Formula: `Total MB = [Days × (86,400 / Interval_s) × (Ball_Index_Bytes + AI_Bytes)] / 1,000,000 + Other_Collections_MB`
    - *Conservative* (`2900 ms` = `29,793.1 balls/day`, `274 B` Ball+Index + `45 B` compact/batched AI commentary = `319 B/ball`, + `15 MB` Match/Users/Predictions/Chat/Leaderboard):
      - 25d (`744,828` balls): **252.6 MB** | 30d (`893,793` balls): **300.1 MB** | 35d (`1,042,759` balls): **347.6 MB** | 39d (`1,161,931` balls): **385.7 MB** | 40d (`1,191,724` balls): **395.2 MB**
    - *Expected* (`2900 ms` = `29,793.1 balls/day`, `274 B` Ball+Index + `120 B` AI commentary = `394 B/ball`, + `15 MB` other collections):
      - 25d: **308.5 MB** | 30d: **367.2 MB** | 35d: **425.8 MB** | 39d: **472.8 MB** | 40d: **484.5 MB**
    - *Worst-Case* (`2500 ms` = `34,560 balls/day`, `285 B` Ball+Index + `120 B` AI commentary = `405 B/ball`, + `20 MB` other collections):
      - 25d (`864,000` balls): **369.9 MB** | 30d (`1,036,800` balls): **439.9 MB** | 35d (`1,209,600` balls): **509.9 MB** | 39d (`1,347,840` balls): **565.9 MB** *(exceeds 512 MB)* | 40d (`1,382,400` balls): **579.9 MB** *(exceeds 512 MB)*
    - **Safe Operating Threshold**: **400 MB** (`~78%` of Atlas M0). Keeping future Day 4 AI commentary under the 400 MB threshold at 39–40 days (`~385–395 MB`) is achievable by storing concise one-line commentary (`<= 45–60 B` average or batched/templated commentary on routine dot/single deliveries) and running `SIMULATOR_INTERVAL_MS=2900`.
  - **Idempotent Migration (`npm run migrate:balls --workspace=server`)**: Defaults to `--dry-run`; pass `--execute` to convert legacy v1 docs (`{ _id, v: { $ne: 2 } }`) in-place via `replaceOne` with round-trip verification while preserving `_id`, `seq`, and `createdAt`.
  - **Measured WebSocket payload sizes**: `425 bytes` per replayed ball; `2,068 bytes` (`~2.0 KB`) on ball 1 up to `~3.2–3.8 KB` mid-2nd-innings for live ball events (which include `match` state).
  - **Egress bandwidth at 0.4 balls/sec (3.2 KB/ball)**:
    - 50 fans: `~64 KB/s` (`0.51 Mbps`)
    - 1,000 fans: `~1.28 MB/s` (`10.2 Mbps`)
    - 100,000 fans: `~128 MB/s` (`1.02 Gbps`) — motivates delta-only live payloads at 100k scale.

## 10. Day 2 Implementation Details (Native WebSockets, Replay & Deployment Findings)

### Native WebSocket Hub & Backpressure
- `server/src/websocket/wsHub.ts` attaches `WebSocketServer({ noServer: true, maxPayload: 16KB })` to the HTTP server on `/ws`.
- Each committed ball is serialized **once** into JSON (`{ type: 'ball', ...CanonicalBall, committedAt, match }`) and fanned out to `subscribersByMatch.get(matchId)`.
- Heartbeat pings every `30s` terminate unresponsive connections; `bufferedAmount > 1 MB` or `liveBuffer.length >= 500` closes slow consumers cleanly with code `1008`.
- `GET /api/matches/:id/snapshot` returns `{ match, snapshotSeq, recentBalls, analytics }` scoped to the active `cycle` so new visitors never download lifetime history.

### Frontend Reconnection & Authoritative State
- `useMatchStream` bootstraps from `/api/matches/:id/snapshot`, connects to `/ws?matchId=demo&since=<snapshotSeq>`, and applies incoming `ball`, `sync`, and `match_state` events through the pure `matchEventReducer`.
- Unexpected closes schedule exponential backoff with jitter (`600ms` base, `15s` cap), preserving the last known scoreboard while displaying `Reconnecting` or `Offline` status.
- Sequence gaps (`seq > lastSeq + 1`) trigger socket close `4009` and immediate replay recovery from `lastSeq`.

### Single-Origin Deployment Architecture
- **Single-Origin Render Web Service**: Express serves the built React `client/dist` static bundle alongside `/api/*` and `/ws` on the same public origin (HTTPS/WSS), eliminating split-origin CORS/proxy issues without needing a separate Vercel frontend.
- **Free-Tier Hosting Caveat**: Render Free spins down after 15 minutes of inactivity (pausing the simulator); external keep-alive or an always-on instance is required for uninterrupted 24/7 simulation through January 31, 2027.

## 11. M4 Predictions & Live Leaderboard Architecture (Dec 23, 2026)

### Locking & Concurrency Guarantee
- `POST /api/matches/:id/predictions` executes `submitPrediction()` inside `matchSimulator.runWithMatchLock(matchId, ...)` — the exact same per-`matchId` promise queue used by `stepMatch()`.
- Eligibility checks `Ball.exists({ matchId, cycle, innings, over: currentOver })` rather than `legalBalls % 6 === 0` alone, so a wide or no-ball on the 1st delivery locks `currentOver` immediately.
- Compound unique index `{ matchId: 1, cycle: 1, innings: 1, over: 1, userId: 1 }` prevents duplicate predictions at the database layer (HTTP `409`) while isolating match cycles.

### Idempotent Settlement & Restart Recovery
- When an over completes (`ball.isLegal && legalBalls % 6 === 0`) or an innings ends (`innings_break` / `completed`), `persistBallAndMatch()` runs `settleOverPredictions()` inside the MongoDB ACID transaction (with standalone fallback).
- Actual over runs sum `battingRuns + extras` from authoritative `Ball` records (including wides and no-balls). `0-5`, `6-10`, `11+` award `10` (exact), `3` (adjacent), or `0` points.
- Predictions for overs that never occur (e.g., innings ends all-out/chase in an earlier over) are marked `status: 'void'` with `0` points.
- Settlement filters `{ status: 'pending' }` so retries are 100% idempotent, and `ensureMatchInitialized()` calls `reconcilePendingPredictions(matchId)` on startup.

### Leaderboard Scope, Tie-Breaking & Realtime Broadcast
- `GET /api/matches/:id/leaderboard` aggregates `Prediction` where `{ matchId, status: 'settled' }` across all cycles of the persistent `demo` match (so earned points are never silently wiped on cycle reset), joining `users` with `$project: { _id: 0, name: 1 }` (no email/PII).
- Deterministic tie-breaking: `totalPoints DESC, correctPredictions DESC, settledPredictions DESC, name ASC, _id ASC`.
- After settlement commits, `MatchSimulator` emits `onLeaderboardUpdated`, and `WebSocketHub` broadcasts `{ type: 'leaderboard', matchId, leaderboard }` without assigning a ball `seq`.
- On reconnect (`sync` with `wasReconnect` or `replayedCount > 0`), the client invalidates `leaderboard` and `my-predictions` queries, and cancels any in-flight HTTP `leaderboard` fetch before applying a newer WebSocket `leaderboard` payload.
- **Measured Storage & Scalability**: Measured `Prediction` BSON sizes are **218 bytes** (`pending`) and **239 bytes** (`settled`), plus an estimated ~180 bytes of index overhead across `_id` and 4 secondary indexes (~419 bytes total logical per settled prediction). At 10 predictions/fan/day over 39 days: 100 active fans ≈ 16.3 MB, 1,000 active fans ≈ 163.4 MB, and 10,000 active fans ≈ 1.63 GB (which would exceed Atlas M0 512 MB). Scaling to 100,000 concurrent fans would require a materialized leaderboard, Redis Pub/Sub fan-out, and horizontal WebSocket servers.
- **Process-Local Mutex Limitation**: `runWithMatchLock(matchId, ...)` serializes predictions and simulator ticks within a single Node.js process; horizontal multi-instance scaling will require a distributed lock or single-writer match owner.

## 12. Phase 3A — Gemini AI Integration & Quota Management (Dec 24, 2026)

### Verified Models, Routing & Decisions API Policy
- **Primary Q&A & Summary Model**: `gemini-3.5-flash-lite` (verified via `models.list()` and live `generateContent`).
- **Primary Moderation & Fallback Model**: `gemini-3.1-flash-lite` (verified via `models.list()` and direct moderation smoke test).
- **Decisions API (`gemini-decision-2`)**: Disabled by default (`GEMINI_DECISIONS_API_ENABLED=false`) because it is inaccessible on the free-tier API key (`INVALID_MODEL`). `createDecision()` is only attempted when explicitly enabled.
- **Moderation Result Semantics**: `AiService.moderateMessage()` returns `status: 'allowed' | 'rejected' | 'unavailable'` (plus `errorCode` when unavailable) so M5 can return HTTP `422` for abusive content and HTTP `503`/`429` for service unavailability while failing closed (`allowed: false`).

### Free-Tier Quotas & QuotaManager Strategy
| Model | Role | Verified Limit (RPM / TPM / RPD) | Configured Operational Cap | Reserved RPD |
|---|---|---:|---:|---:|
| `gemini-3.5-flash-lite` | Q&A, Summaries, Mod Fallback | 15 / 250,000 / 500 | 12 / 200,000 / 450 | 50 |
| `gemini-3.1-flash-lite` | Moderation, Q&A Fallback | 15 / 250,000 / 500 | 12 / 200,000 / 450 | 50 |

- **Note on Quota Independence**: While Google AI Studio displays separate per-model rows, quota independence between `gemini-3.5-flash-lite` and `gemini-3.1-flash-lite` is not guaranteed without project-level verification; cross-model fallback is therefore guarded by each model's own conservative cap (`12 RPM / 200k TPM / 450 RPD`).
- **Reset, Atomicity & Retention**: RPM/TPM use bounded 60-second sliding windows in memory; RPD resets at **Midnight Pacific Time (`America/Los_Angeles`, handling both PST and PDT)** and is enforced atomically in MongoDB (`AiQuotaUsage` with conditional `requestsUsed < effectiveRpdLimit` update + 30-day TTL index on `updatedAt`).
- **SDK Retry & Concurrency Safety**: `SdkGeminiClient` configures `httpOptions.retryOptions.attempts = 1` (disabling the SDK's default 5-attempt auto-retry) and passes `AbortSignal` on timeouts, while `AiService` bounds in-flight requests (`maxInFlight = 8`) so every outgoing HTTP attempt is accounted for.
- **Limitations**: Application-side quota tracking is single-process for RPM/TPM (multi-instance deployment would require shared Redis counters) and cannot observe external requests made outside this backend using the same Google Cloud project/API key.
- **Commentary Policy (Zero Runtime Cost)**: Ball-by-ball commentary will use a deterministic, versioned library of AI-authored templates populated with authoritative cricket data (0 runtime Gemini API calls) and is **not** fresh per-ball generative AI inference.
- **Manual Smoke Test**: Run `npm run smoke:ai --workspace=server` (never executed in CI or `npm test`).

## 13. M5 — Real-Time Fan Chat & AI Moderation (Dec 24, 2026)

### Chat Pipeline & Non-Blocking Guarantee
- `POST /api/matches/:id/chat` validates `Match.exists`, normalizes Unicode (`NFC`, strips control chars, max 280 code points), enforces the `5 attempts / 10s` per-user sliding-window rate limit (counting rejected attempts and setting `Retry-After`), runs deterministic spam/profanity pre-filters, checks `ModerationCache` (SHA-256 of `v1:<normalizedText>`, bounded 500-entry LRU, 1h TTL, never caching `unavailable`), and calls `aiService.moderateMessage()` (`gemini-3.1-flash-lite` primary, `gemini-3.5-flash-lite` fallback).
- Chat submission **never** acquires `matchSimulator.runWithMatchLock`, so slow AI moderation never blocks cricket ball persistence or WebSocket delivery.
- Approved messages are persisted to `ChatMessage` (`{ matchId, userId, displayName, text, createdAt }` with index `{ matchId: 1, createdAt: -1, _id: -1 }`) and broadcast over `/ws` as `{ type: "chat", matchId, message }` without assigning a ball `seq`.
- **Reconnect Recovery**: On WebSocket reconnect (`wasReconnect`), the client invalidates `chat-history` (`GET /api/matches/:id/chat?limit=30`) and merges recent history with live `chat` events by `message.id` (only recent history is recovered, not unlimited replay).

### Purpose-Specific Quota Allocation & Measured Chat Storage
- `QuotaManager` enforces per-purpose daily budgets atomically in MongoDB (`AiQuotaUsage.purposeUsage`):
  - `gemini-3.1-flash-lite` (450 RPD): `moderation: 350`, `qa: 50`, `summary: 0` (50 unallocated safety reserve).
  - `gemini-3.5-flash-lite` (450 RPD): `qa: 300`, `summary: 50`, `moderation: 50` (50 unallocated safety reserve).
- **Measured `ChatMessage` BSON sizes**: typical ASCII **159 B**, max 280 ASCII **400 B**, max 280 Hindi **960 B**, max 280 4-byte Unicode **1,240 B**, max 80-char displayName **198 B** (+ ~90 B estimated index overhead).
- **Per-User Daily Quota (`UserChatQuotaUsage`)**: **99 B** BSON (+ ~80 B estimated index overhead) persisted atomically in MongoDB with a 3-day TTL index on `updatedAt` (~0.54 MB for 1,000 active chatters/day).
- **39-day chat projections (typical ~249 B logical)**: 100 msgs/day ≈ **0.97 MB**, 400 msgs/day ≈ **3.88 MB**, 1,000 msgs/day ≈ **9.71 MB** (fits inside Atlas M0 without deleting match history; single-process 5/10s rate limiter would move to Redis for multi-instance scaling).
- **Privacy**: Submitted chat text is sent to Google Gemini for moderation; emails, JWTs, and raw provider errors are never sent or exposed.

## 14. Phase 3D — Dynamic Factual Ball-by-Ball Commentary (Dec 24, 2026)

### Architecture & Zero-Cost Factual Grounding
- **Template Library (`server/src/services/commentary/`)**: **425** distinct AI-authored templates across 11 categories (`dot: 42`, `single: 42`, `double: 32`, `triple: 22`, `four: 52`, `six: 52`, `wicket: 62`, `wide: 27`, `no_ball: 27`, `free_hit: 30`, `milestone: 37`).
- **Transparency**: Ball-by-ball commentary uses AI-authored templates populated deterministically with verified `CanonicalBall` data (**0 runtime Gemini API calls**, not fresh per-ball generative AI inference).
- **Deterministic Selection**: Uses `COMMENTARY_TEMPLATE_VERSION` (`v1`) + FNV-1a 32-bit hash of `v1:${matchId}:${cycle}:${innings}:${seq}:${category}` so live events and historical replay produce identical commentary. (Note: future edits to `v1` templates could alter historical replay text unless an immutable versioned template map is retained.)
- **Factual Grounding**: Uses only verified `CanonicalBall` fields (`batter`, `bowler`, `battingRuns`, `extras`, `extraType`, `isLegal`, `isFreeHit`, `wicket`, `scoreSnapshot`). Never invents shot direction, ball speed, fielding positions, weather, or unsupported milestones. Handles free-hit run-outs, wickets on the final ball of an over, and chases/milestones completed via extras.
- **Storage & Bandwidth**: **0 bytes** added to MongoDB (`serializeBall()` computes `commentary` on read for both compact v2 and legacy v1). Adds **~75 bytes** average (**103 bytes** max in benchmark) per serialized ball event (~1.5 KB/s at 50 fans, ~30.0 KB/s at 1,000 fans, ~3.0 MB/s at 100,000 fans at 2.5s intervals).
- **Performance (10,000 ops)**: median **0.0048 ms**, p95 **0.0153 ms**, max **1.0093 ms**.

---

## 15. Phase 3E — Grounded Ask the Match AI Assistant (Dec 24, 2026)

### Grounded Pipeline (`server/src/services/ask/`)
- **Mandatory Endpoint**: `POST /api/matches/:id/ask` (`requireAuth`, permits both `fan` and `admin`; `401` when unauthenticated).
- **Whitelisted Read-Only Retrieval (`matchDataTools.ts`)**: 10 Zod-validated tools (`getMatchOverview`, `getBattingStats`, `getBowlingStats`, `getPlayerStats`, `getRecentDeliveries`, `getOverSummary`, `getChaseSituation`, `getMatchResult`, `getInningsStats`, `getTeamComparison`). Every `Ball` query filters `{ matchId, cycle, seq: { $lte: match.lastSeq } }` and decodes compact v2 / legacy v1 documents via `serializeBall()`. Gemini never generates MongoDB queries or code.
- **Hybrid Intent Resolution (`intentResolver.ts`)**: Deterministic regex/entity routing handles common questions (top scorer, top bowler, run rate, chase math, over summaries, recent balls, player stats, innings comparison, match result) and adversarial/unsupported refusals (weather, ball speed, shot direction, career records, secret extraction) with **0 Gemini calls**. Unmatched cricket questions fall back to `gemini-3.5-flash-lite` structured JSON intent classification (`purpose: 'qa'`).
- **Hallucination Prevention (`factBuilder.ts`, `answerValidator.ts`, `answerRenderer.ts`)**:
  - `buildFactBundle()` computes `VerifiedFact[]`, `mandatoryFactIds[]`, `sources`, and `deterministicAnswer` strictly from authoritative server data.
  - Gemini receives only `VerifiedFact[]` and returns a `.strict()` `AnswerPlan` (`supported`, `answerStyle: 'concise' | 'detailed' | 'comparison'`, `selectedFactIds[]`, `refusalReason`) with **zero** free-form factual prose.
  - `validateAnswerPlan()` rejects unexpected fields, unknown `selectedFactIds`, omitted `mandatoryFactIds` (e.g., tied leaders), and orphaned entity statistics; `renderGroundedAnswer()` renders all prose and facts exclusively from server-owned templates, falling back to `deterministicAnswer` (`answerMode: 'deterministic_fallback'`) on AI unavailability, timeout, or validation failure.
- **Rate Limits, Cache & Storage**:
  - Sliding window `5` requests / `60s` per user (`AskRateLimiter`), plus MongoDB-backed `UserAskQuotaUsage` (`20/day` PT, 3-day TTL on `updatedAt`, 99 bytes BSON/doc).
  - Snapshot-keyed LRU `AskCache` (`matchId`, `cycle`, `lastSeq` or `completed:<cycle>`, normalized question, `toolKey` + args; 15s live / 5m completed TTL) with in-flight promise deduplication; transient fallbacks while AI is enabled are never cached.
  - Single-process `AskRateLimiter` and `AskCache` are in-memory per Node instance; horizontal scaling requires shared Redis state.

---

## 16. Phase 3F — Gold AI Innings Summaries (Dec 24, 2026)

### Hybrid Architecture (`server/src/services/summary/`)
- **Automatic Deterministic Summaries (`GET /api/matches/:id/innings/:innings/summary?cycle=N`)**: Public endpoint making **0 Gemini calls**. Reconstructs completed innings facts lazily from committed `Ball` documents (both compact v2 and legacy v1 via `serializeBall()`) and `Match` metadata, rejecting in-progress innings (`409`) and missing cycles (`404`). Returns a deterministic 3-highlight summary unless a persisted Gemini selection already exists.
- **On-Demand Gemini Enhancement (`POST /api/matches/:id/innings/:innings/summary/generate`)**: Authenticated endpoint (`requireAuth`) using `purpose: 'summary'` (`GEMINI_PRIMARY_SUMMARY_RPD=50`, `SUMMARY_OVERALL_DEADLINE_MS=8000`). Gemini receives only a bounded list of server-computed `SummaryHighlightCandidate`s and returns a `.strict()` `SummaryPlan` (`selectedHighlightIds: [id1, id2, id3]`, `summaryStyle: 'balanced' | 'batting_focused' | 'bowling_focused'`). `validateSummaryPlan()` enforces 3 unique valid IDs; `renderSummaryHighlights()` renders all text from server-owned templates.
- **Persistent Caching & Storage**:
  - `InningsSummary` (~268 bytes BSON/doc) stores only `{ matchId, cycle, innings, finalSeq, summaryVersion, selectedHighlightIds, summaryStyle, modelName, generatedAt }` with a unique compound index `{ matchId, cycle, innings, finalSeq, summaryVersion }`.
  - Cache hits consume **0** Gemini quota and **0** user daily budget (`UserSummaryQuotaUsage`, ~80 bytes BSON/doc, 3-day TTL, `5/day` PT; `SummaryRateLimiter` `3/60s`).
  - At up to `50` uncached AI generations/day over 39 days (1,950 docs), `InningsSummary` adds < **0.6 MB** logical BSON + index overhead.
- **Competition Limitation**: Because AI enhancement is triggered on demand (to stay within the 50 RPD free-tier summary budget across ~144 simulated innings/day) rather than automatically for every simulated innings, only innings enhanced on demand (or served from persistent cache) carry `gemini_grounded` selections; all others automatically receive deterministic 3-highlight summaries.

---

## 17. Phase 4A — Production-Ready Simulator Cadence Correction (Dec 25, 2026)

### Root Cause & Scheduling Architecture (`server/src/simulator/matchSimulator.ts`)
- **Previous Limitation**: `MatchSimulator` scheduled `setTimeout(..., intervalMs)` in a `finally` block *after* `stepMatch()` completed, adding DB commit latency (`~26–34 ms` median, up to `~87–375 ms` p95/spike) onto every tick. Additionally, `innings_break` and `completed` transitions consumed a full extra `intervalMs` tick without emitting a delivery, causing `~5,055 ms` inter-delivery gaps at `2500 ms`.
- **Processing-Aware Monotonic Scheduler**: `start()` now records `tickStartMs = this.nowFn()` (`performance.now()` by default) and computes `nextDelay = Math.max(SAFE_MIN_DELAY_MS, this.intervalMs - elapsedMs)` where `SAFE_MIN_DELAY_MS = 50`. Slow overruns (`elapsedMs > intervalMs`) clamp to `50 ms` without burst catch-up, while DB exceptions back off to a full `this.intervalMs` delay to prevent tight retry loops. `stop()` clears pending timers and resets `activeTimer = null` cleanly.
- **Zero-Gap Automatic Transitions (`runAutomaticTick()`)**: Inside the serialized `runWithMatchLock()` turn, automatic ticks advance through up to `MAX_PHASE_TRANSITIONS_PER_TICK = 2` non-live phases (`completed -> cycle reset` and/or `innings_break -> live`) and immediately commit the next eligible delivery in the same turn. `stepMatch()` preserves its exact single-step contract for unit tests and `POST /api/matches/:id/simulate`.
- **Upcoming-Phase Over 1 Prediction Eligibility (`server/src/services/prediction.service.ts`)**: Because `runAutomaticTick()` advances `innings_break` / `completed` and commits Ball 1 of the next innings/cycle in one serialized turn, `getEligibleUpcomingOver()` and `submitPrediction()` now expose Over 1 of the upcoming phase during the preceding break interval (`innings_break -> (cycle, innings: 2, over: 1)`, `completed -> (cycle + 1, innings: 1, over: 1)`). `eligibleCycle` and `eligibleInnings` are strictly server-derived (never trusting client cycle values), serialized against transitions via `runWithMatchLock()`, preserved across `reconcilePendingPredictions()`, and locked immediately on the first committed delivery (including wides and no-balls). `PredictionPanel` displays the upcoming innings/cycle target clearly.
- **Bounded In-Memory Diagnostics**: `getCadenceDiagnostics()` tracks rolling `500`-sample committed-delivery gaps (recorded immediately after `persistBallAndMatch()` returns, before `emitter.emit('ball')`), processing durations, overruns, and transition counts purely in memory (`0` DB writes, `0` BSON overhead).

### Isolated `MongoMemoryReplSet` Cadence Benchmark (Dec 25, 2026)
- **Extended `2500 ms` Baseline (`0 ms` artificial DB delay, `52` committed-delivery gaps across `innings_break` and `completed -> cycle 2`)**:
  - Median gap: `2508.11 ms` (diagnostics: `2508.54 ms`), p95: `2517.31 ms` (`2517.23 ms`), max: `2522.38 ms` (`2522.41 ms`), gaps > `3000 ms`: `0 / 52`.
  - Max innings transition gap: `2522.38 ms`; max cycle transition gap: `2502.61 ms`.
  - Processing duration: median `13.18 ms`, max `25.90 ms`; scheduler overruns: `0`.
- **`2500 ms` Elevated DB Latency (`350 ms` artificial `Ball.create` delay, `12` gaps across `innings_break` and `completed -> cycle 2`)**:
  - Median gap: `2500.46 ms` (diagnostics: `2504.76 ms`), p95/max: `2532.33 ms` (`2532.39 ms`), gaps > `3000 ms`: `0 / 12`.
  - Max innings transition gap: `2531.37 ms`; max cycle transition gap: `2532.33 ms`.
  - Processing duration: median `383.59 ms`, max `405.83 ms`; scheduler overruns: `0`.
- **Production Recommendation**: Keep `SIMULATOR_INTERVAL_MS=2500` in production to preserve ~`470–500 ms` jitter headroom below the `3000 ms` competition ceiling (note: local `MongoMemoryReplSet` benchmarks do not guarantee production Atlas M0 / Render network latency).

### 39-Day Storage Impact at `2500 ms` Cadence
- **Delivery Count**: `39 days * 86,400 s/day / 2.5 s = 1,347,840` deliveries (`+185,909` deliveries / `+16.0%` vs `1,161,931` at `2900 ms`).
- **Conservative Total Database Projections (`274 B`/Ball including estimated indexes)**:
  - `Ball` collection only: `~352.20 MiB`
  - Low total activity (all collections): `~359.34 MiB`
  - Medium total activity (all collections): `~398.01 MiB`
  - High total activity (all collections): `~510.51 MiB`
  - **Important Capacity Note**: `Ball`-only headroom (`~159.80 MiB` under `512 MiB`) is **not** equivalent to total database headroom; under High activity (`~510.51 MiB`), total projected logical storage approaches MongoDB Atlas M0's `512 MiB` (`536,870,912 B`) limit due to `Prediction`, `ChatMessage`, `User`, `Match`, `InningsSummary`, and quota collections.

---

## 18. Phase 4B — Single-Origin Production Configuration & Node.js 24 LTS (Dec 25, 2026)

### Node.js Runtime & Build Alignment
- **Selected Runtime**: Node.js **24 LTS** (`engines.node: ">=24.0.0 <25.0.0"`, `.node-version: 24`, GitHub Actions `node-version: '24'`, `render.yaml` `runtime: node`), matching the verified `v24.14.0` runtime and all installed dependencies (`mongoose@9.13.6`, `zod@4.6.7`, `vite@5.4.21`, `express@4.21.2`, `@google/genai@3.12.0`, `ws@8.23.4`).
- **Root Production Commands**: `npm ci`, `npm run build` (`tsc -p tsconfig.json` -> `server/dist/index.js` + `vite build` -> `client/dist`), and `npm start` (`node server/dist/index.js`). `server/src/config/loadEnv.ts` resolves `server/.env` via `import.meta.url` (`override: false`) so `npm start` from the repository root loads `server/.env` locally while preserving Render platform environment variables and operating cleanly when no `.env` file exists.

### Single-Origin Express + SPA + WebSocket Serving (`server/src/app.ts`, `server/src/index.ts`)
- **Static Path Resolution**: Uses `import.meta.url` (`path.resolve(__dirname, '../../client/dist')`), independent of `process.cwd()`. `assertClientBuildExists()` fails startup cleanly in `NODE_ENV=production` if `client/dist/index.html` is missing.
- **Route Isolation & Cache Policy**:
  1. `/api/health` (`{"status":"ok"}`), `/api/status`, `/api/auth`, `/api/matches` are mounted first, followed immediately by `/api` `notFoundHandler` so unknown `/api/*` paths always return JSON `404`.
  2. `express.static` serves `/assets/*` (hashed Vite bundles) with `Cache-Control: public, max-age=31536000, immutable` and `index.html` with `Cache-Control: no-cache, must-revalidate`.
  3. Missing static assets (`/assets/*` or file extensions) return `404`, never `index.html`.
  4. `GET`/`HEAD` navigation routes (excluding `/ws`) fall back to `client/dist/index.html` for React Router.
- **Same-Origin Client**: `client/src/services/api.ts` uses relative `/api` paths when `VITE_API_BASE_URL` is unset; `client/src/services/websocket.ts` derives `ws://` / `wss://` from `window.location` (`/ws?matchId=...&since=...`).
- **Security & Shutdown**:
  - `app.set('trust proxy', 1)` in production for single-hop Render reverse-proxy IP accuracy without trusting arbitrary `X-Forwarded-For` chains.
  - Helmet CSP sets `connect-src 'self'` plus exact `ws://`/`wss://` origins derived from `CLIENT_ORIGIN` (no wildcard `ws:`/`wss:`), and disables `upgrade-insecure-requests` only when `CLIENT_ORIGIN` is exclusively `http://`.
  - Production startup binds `0.0.0.0:$PORT`, requires `MONGODB_URI`, initializes/recovers match state before starting the single `MatchSimulator` (`2500 ms`), and optionally runs `bootstrapAdminOnStartup()` only when `ADMIN_BOOTSTRAP_ON_STARTUP=true` (disabled by default; refuses to promote existing non-admin accounts and never overwrites existing admin passwords on restart).
  - `SIGINT`/`SIGTERM` shutdown is guarded against re-entry with a `10,000 ms` bounded timeout: calls `server.close()` first to stop accepting new HTTP/WS connections -> stops simulator ticks (`await matchSimulator.stop()`) -> closes `WebSocketHub` -> closes idle sockets and awaits `server.close()` -> disconnects MongoDB -> clears timeout.

---

## 19. Phase 4C — Voice-Based Ask the Match (Dec 25, 2026)

- **Browser-Native Speech Input (`client/src/hooks/useSpeechRecognition.ts`)**: Feature-detects `window.SpeechRecognition` and `window.webkitSpeechRecognition` with strict TypeScript interfaces. Enforces explicit user activation, `en-IN` default language, `15,000 ms` bounded sessions, `500`-char truncation, monotonic `sessionIdRef` stale-callback protection, duplicate-session prevention, React StrictMode unmount cleanup, and automatic abort on logout or match/cycle change.
- **Optional Read-Aloud (`client/src/hooks/useSpeechSynthesis.ts`)**: Feature-detects `window.speechSynthesis` and `SpeechSynthesisUtterance`, prefers `en-IN` (or `en`) voices, cancels overlapping playback before speaking, never auto-plays, and cleans up on unmount/logout/cycle change.
- **Zero Added Backend/API Cost**: Reuses `POST /api/matches/:id/ask` with zero new backend endpoints, zero new npm dependencies, zero extra Gemini keys/calls for speech, and zero audio/transcript persistence. Helmet CSP and server headers require no relaxation (`microphone` is not blocked; works on `localhost` and HTTPS).

---

## 20. Phase 4D — Production-Ready Offline PWA Scorecard (Dec 26, 2026)

- **Manifest & Icons**: `client/public/manifest.webmanifest` (`name: "Krikbuzz Live"`, `short_name: "Krikbuzz"`, `display: "standalone"`, `#090E17` dark theme) with original `192x192`, `512x512`, and `512x512` maskable PNG icons under `client/public/icons/`.
- **Build-Generated Service Worker (`client/public/sw.js` + `client/vite.config.ts`)**: Zero new npm dependencies; `krikbuzzPwaPrecachePlugin()` injects the exact hashed `client/dist` asset list and SHA-256 cache version at build time (`krikbuzz-shell-<hash>`). Registered in production only (`client/src/pwa/registerSw.ts`) with explicit user-triggered `SKIP_WAITING` updates. Strictly excludes `/api/*`, `/ws`, `Authorization` headers, non-`GET` mutations, and cross-origin requests; `sw.js` and `manifest.webmanifest` are served with `Cache-Control: no-cache, must-revalidate`.
- **Bounded IndexedDB Public Snapshot Store (`client/src/pwa/offlineSnapshotStore.ts`)**: Schema `v1` (`krikbuzz-offline-db` / `matchSnapshots`), storing only public `MatchData` (score, overs, batting/bowling scorecards, result), `analytics`, and up to `20` recent public deliveries per match (max `3` match records). Validates records on read/write, rejects older `(cycle, snapshotSeq)` overwrites, coalesces live writes (`1500 ms` trailing + flush on `visibilitychange`/`pagehide`/offline), and handles unavailable IndexedDB or quota errors gracefully.
- **Reconnection & Recovery (`client/src/hooks/useMatchStream.ts`)**: Hydrates cached snapshot immediately on cold offline start (never overwriting newer authoritative server state), disables mutations while offline, and on reconnect either resumes via `/ws?matchId=...&since=<seq>` (when session already had authoritative sync) or fetches `/snapshot` first + `/ws` (when resuming from cold offline storage across potential cycle/DB resets).

---

## 21. Phase 4E — Wicket Web Push Notifications (Dec 26, 2026)

- **VAPID & Dependency Footprint**: Uses `web-push` (`0` npm audit vulnerabilities) with startup Zod validation when `PUSH_ENABLED=true` (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` via `mailto:` or `https://`). Private keys never leave the server; `/api/push/config` exposes only `{ enabled, publicKey }`.
- **SSRF & Ownership Hardening (`server/src/services/push/pushEndpointValidator.ts`, `pushService.ts`)**: Endpoints must use `https:` without embedded credentials, custom ports, IPs, or localhost, and must match exact `fcm.googleapis.com` or `^[a-z0-9-]+\.notify\.windows\.com$`. `PushSubscription` enforces unique `endpoint` ownership (`409` on cross-account hijack), serialized per-user (`3`) and global (`25` default, configurable up to `500`) caps via `withSubscriptionWriteLock`, and logout cleanup (`cleanupBrowserPushOnLogout` captures the Bearer token before clearing `localStorage`).
- **Post-Commit Non-Blocking Dispatch (`WicketPushDispatcher`)**: Listens to `matchSimulator.onBallCommitted` (never inside MongoDB transactions, match locks, WS replay, or startup recovery). Deduplicates by `wicket:<matchId>:<cycle>:<seq>` (`500`-entry bounded ring), bounds queue (`100`) and concurrency (`5`), sets `TTL=60s` and `timeout=5000ms`, conditionally deletes `404`/`410` expired endpoints (`{ _id, endpoint }`), preserves subscriptions on `429`/`401`/network errors, and drains cleanly within `3000 ms` on shutdown.
- **Service Worker & Client UI (`client/public/sw.js`, `usePushNotifications.ts`, `Navbar.tsx`)**: Explicit Bell popover opt-in/opt-out (`prompt`, `granted_unsubscribed`, `subscribed`, `denied`, `offline`, `disabled`, `unsupported`, `auth_required`), VAPID key mismatch reconciliation, bounded SW `SEEN_PUSH_EVENT_IDS` deduplication with `tag: payload.eventId`, and same-origin `notificationclick` navigation.
- **Storage & Traffic Projections**:
  - Measured `PushSubscription` BSON document size: **`416` bytes** (+ ~`180–220` bytes estimated indexes = ~`600–636` bytes/subscription): `~0.015 MiB` at `25` subs, `~0.03 MiB` at `50` subs, `~0.12 MiB` at `200` subs, `~0.30 MiB` at `500` subs (<`0.06%` of Atlas M0 `512 MiB`).
  - Outbound push volume (~`250` wickets/day at `2500 ms` cadence): `~6,250` req/day at `25` subs (default), `~12,500` req/day at `50` subs, `~50,000` req/day at `200` subs, `~125,000` req/day at `500` subs.
- **Horizontal Scaling Note**: The in-memory `WicketPushDispatcher` queue and deduplication set assume a single Render Web Service instance (`numInstances: 1`). Multi-instance scaling would require a shared Redis/BullMQ queue or leader election.

---

## 22. Phase 5B.1 & 5B.2 — Multi-Theme Broadcast UI & Original Branding (Dec 26, 2026)

- **Four Accessible Themes**: Semantic CSS custom properties in `client/src/index.css` (`Stadium Midnight`, `Ivory Pavilion`, `Electric Arena`, `Royal Turf`), applied synchronously before paint via CSP-safe external `client/public/theme-init.js` and persisted in `localStorage`. `ThemeProvider` wraps above `AuthProvider` and `MatchStreamProvider` so switching themes never reconnects WebSockets or resets match/auth state.
- **Original Broadcast Identity**: Custom Broadcast Ball SVG logo (`favicon.svg`, `BrandLogo.tsx`), regenerated anti-aliased `192`/`512`/maskable PNG icons, and original SVG team crests for `MUM` and `BLR` (`TeamLogo.tsx`, `2.88 KB` combined SVGs) with automatic monogram fallbacks.
- **UX & Commentary Precision**: Compact scoreboard with inline `CRR`, `balls left`, `Tgt`, and `RRR`, adjacent team crests, 2nd-innings chase progress meter, live-only boundary/wicket flash animations (respecting `prefers-reduced-motion`), human-readable dismissal labels (`formatDismissalLabel`), natural cricket dismissal grammar (run-outs never credited to bowlers), and read-only guest prediction bucket preview.

---

## 23. Architecture Diagrams (Mermaid)

### 23.1 High-Level System Architecture
```mermaid
flowchart LR
  Fan["Fan / Admin Browser (PWA + Voice + Push)"] -->|"HTTPS /api/* & WSS /ws"| Express["Single-Origin Express Server (Node 24)"]
  Express --> SPA["Static React SPA (client/dist)"]
  Express --> Sim["Single MatchSimulator (2500ms)"]
  Express --> WS["Native WebSocket Hub (/ws)"]
  Express --> AI["Gemini AI Service + Quota Manager"]
  Express --> Push["WicketPushDispatcher (web-push)"]
  Sim --> Mongo["MongoDB Atlas M0 (Replica Set)"]
  Express --> Mongo
  AI --> Gemini["Google Gemini API (Flash Lite)"]
  Push --> PushSvc["FCM / WNS Push Services"]
```

### 23.2 Cricket Simulator & Transactional Persistence
```mermaid
sequenceDiagram
  participant T as Scheduler (2500ms)
  participant L as Match Lock (inFlightByMatch)
  participant E as Cricket Engine
  participant DB as MongoDB Transaction
  participant Em as EventEmitter (Post-Commit)
  T->>L: Acquire lock for "demo"
  L->>E: applyDelivery / advanceMatchPhase
  E-->>L: nextState + compact v2 Ball
  L->>DB: Insert Ball + Update Match + Settle Over Predictions
  DB-->>L: Commit OK
  L->>Em: Emit ballCommitted / phaseChanged / leaderboardUpdated
```

### 23.3 WebSocket Connection & Event Delivery
```mermaid
flowchart TD
  C["Client connects /ws?matchId=demo&since=seq"] --> V{"Valid matchId, since & Origin?"}
  V -- "No" --> Close["Close (1008 / 403 / 4004)"]
  V -- "Yes" --> Buf["Register client in 'replaying' mode + liveBuffer"]
  Buf --> HW["Read Match.lastSeq high-water mark H"]
  HW --> Q["Query MongoDB Balls (seq after since, up to H)"]
  Q --> SendR["Send historical 'ball' events in seq order"]
  SendR --> Drain["Drain liveBuffer (seq after lastSentSeq)"]
  Drain --> Sync["Send 'sync' frame & switch mode to 'live'"]
```

### 23.4 WebSocket Disconnect, Replay & Reconnection
```mermaid
sequenceDiagram
  participant Client as React Client (useMatchStream)
  participant Hub as WebSocketHub
  participant DB as MongoDB Balls
  Client --x Hub: Network drop (lastSeq = 120)
  Note over Client: Exponential backoff + Offline banner
  Client->>Hub: Reconnect /ws?matchId=demo&since=120
  Hub->>DB: Find seq > 120 ordered asc
  DB-->>Hub: Balls 121..125
  Hub-->>Client: Replay 121..125 + sync
  Hub-->>Client: Live stream 126, 127... (0 gaps, 0 dupes)
```

### 23.5 Prediction Submission, Locking & Settlement
```mermaid
flowchart LR
  Sub["POST /api/matches/:id/predictions"] --> Auth["JWT + fan role"]
  Auth --> Lock["runWithMatchLock(matchId)"]
  Lock --> Check{"Over not started?"}
  Check -- "No" --> R409["409 Locked / 400 Invalid"]
  Check -- "Yes" --> Insert["Insert Prediction (unique index)"]
  Insert --> Pend["status: pending"]
  Pend --> OverEnd["Over completes (Ball committed)"]
  OverEnd --> Settle["Idempotent settlement (10 / 3 / 0 pts)"]
  Settle --> LB["Broadcast 'leaderboard' over WS"]
```

### 23.6 AI Moderation Pipeline
```mermaid
flowchart TD
  Msg["POST /api/matches/:id/chat"] --> Rate["Sliding Window (5 msgs / 10s)"]
  Rate -- "Exceeded" --> E429["429 Too Many Requests"]
  Rate -- "OK" --> Det["Deterministic Safety & Prompt-Injection Filter"]
  Det -- "Blocked" --> E422a["422 Rejected (0 AI cost)"]
  Det -- "Pass" --> Cache{"Moderation Cache Hit?"}
  Cache -- "Yes" --> Decision["Allow / Reject"]
  Cache -- "No" --> Gem["Gemini Moderation (fail-closed) + Daily Budget"]
  Gem -- "Unavailable" --> E503["503 Service Unavailable"]
  Gem -- "Abusive" --> E422b["422 Rejected"]
  Gem -- "Allowed" --> Save["Persist ChatMessage + WS Broadcast"]
```

### 23.7 Grounded Ask the Match Pipeline
```mermaid
flowchart LR
  Q["POST /api/matches/:id/ask"] --> Auth["JWT + Rate Limit + Daily Budget"]
  Auth --> Cache{"Snapshot-aware Cache?"}
  Cache -- "Hit" --> Resp["Return Cached Verified Answer"]
  Cache -- "Miss" --> Intent["Gemini Intent Classification"]
  Intent --> Tools["10 Whitelisted Read-Only Retrieval Tools"]
  Tools --> Facts["Verified Match Facts (MongoDB)"]
  Facts --> Plan["Gemini Constrained AnswerPlan (Strict Zod)"]
  Plan --> Render["Server-Owned Template Renderer (No Freeform Numbers)"]
  Render --> Resp
```

### 23.8 Offline PWA Architecture
```mermaid
flowchart TD
  Online["Online Visit"] --> SW["Register sw.js (App Shell Precache)"]
  Online --> IDB["IndexedDB (krikbuzz-offline-db v1, max 3 matches, max 20 balls)"]
  Offline["Offline / Refresh"] --> Shell["sw.js Serves Cached App Shell"]
  Shell --> Hydrate["useMatchStream Hydrates Public Snapshot"]
  Hydrate --> UI["Amber 'CACHED · OFFLINE' Banner + Mutations Disabled"]
  UI --> Rec["Back Online: Snapshot + /ws?since=seq"]
```

### 23.9 Wicket Push Notification Pipeline
```mermaid
flowchart LR
  Ball["Committed Wicket Ball (post-commit)"] --> Emit["matchSimulator.onBallCommitted"]
  Emit --> Disp["WicketPushDispatcher (dedup + bounded queue/concurrency)"]
  Disp --> Subs["Query PushSubscription (FCM / WNS allowlist)"]
  Subs --> Send["web-push sendNotification (VAPID, TTL=60s, no redirects)"]
  Send -- "404 / 410" --> Del["Conditional Delete (_id and endpoint)"]
  Send -- "201" --> SW["Browser sw.js 'push' to OS Notification"]
```

---

## 24. Scaling to 100,000 Concurrent Fans

*Clearly distinguishing **implemented architecture** (single-instance Render Free) from **proposed future architecture** (requiring paid/managed infrastructure beyond ₹0).*

1. **First Bottleneck (Single Node.js Process)**:
   - One Render Free instance (`512 MB` RAM, `~0.1 CPU`) will hit **CPU event-loop saturation and outbound fan-out bandwidth** long before MongoDB limits. Sending a `1 KB` JSON frame to `100,000` WebSocket sockets every `2.5 s` requires `~100 MB` per tick (`~320 Mbps` outbound sustained) and exceeds single-process socket/memory limits.
2. **Proposed WebSocket Fan-Out & Horizontal Scaling**:
   - Place a **Layer-7 load balancer** (with WebSocket upgrade support) in front of `N` stateless WebSocket gateway instances (e.g., `20–50` pods handling `2,000–5,000` connections each).
   - Introduce **Redis Pub/Sub** (or NATS/Kafka) with separate `pub`/`sub` connections so the single authoritative simulator publishes committed `ball`, `phase`, `leaderboard`, and `chat` events once, and every gateway fans out to its local sockets.
3. **Database Read/Write Considerations**:
   - Writes remain **single-writer** (one authoritative simulator committing `1` ball every `2.5 s` — trivial for MongoDB).
   - Reads during **reconnection storms** (`100,000` clients reconnecting with `?since=seq`) would overwhelm MongoDB if uncached. Mitigate with **shared Redis/in-memory ring buffer** of the last `500` committed balls + **read replicas** + **jittered exponential reconnect backoff**.
4. **Distributed Coordination Requirements**:
   - **Simulator ownership**: Leader election (e.g., Redis lease or MongoDB lease doc) ensuring exactly one active simulator.
   - **Prediction locking**: Move from process-local `runWithMatchLock` to MongoDB atomic transaction/conditional check across instances.
   - **Rate limits & AI quotas**: Move `express-rate-limit` and `SlidingWindowRateLimiter` / Gemini RPM-TPM windows to Redis.
   - **Wicket push**: Enqueue wicket jobs to a shared queue (e.g., BullMQ) with idempotency key `wicket:<matchId>:<cycle>:<seq>` so push notifications fire once.
5. **Why Omitted in Production Today**:
   - Audited in Phase 4F.1: running even **two** 24/7 Render Free services consumes `~1,488 h/mo` (exceeding Render's `750 h/mo` workspace cap in `~15.6` days), and `1.07M+` monthly deliveries exceed Upstash Free's `500k` command limit in `~14` days. Staying single-instance keeps production strictly at **₹0** through January 31, 2027.



