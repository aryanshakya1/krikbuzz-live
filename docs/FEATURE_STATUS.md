# Krikbuzz Live — Competition Feature Status Matrix

Source of truth: [REQUIREMENTS.md](./REQUIREMENTS.md) and original India AI Open Round 2 evaluation criteria.

Statuses are evaluated **strictly**:
- **Complete**: Meets the requirement end-to-end in production code and verified tests.
- **Partial**: Implemented with deliberate scope/budget adaptations documented transparently below.
- **Not Implemented**: Intentionally omitted.

---

## Mandatory Milestones (100 Base Points)

| ID | Max Pts | Requirement | Status | Primary Source Files | Verification / Tests | Notes & Limitations |
|---|---:|---|---|---|---|---|
| **M1** | 10 | Signup/login, JWT Bearer auth, `fan` & `admin` roles, `bcryptjs` hashing, no privilege escalation, admin seed script | **Complete** | `server/src/models/User.ts`, `server/src/services/auth.service.ts`, `server/src/middleware/auth.ts`, `server/src/routes/auth.routes.ts`, `server/src/scripts/seedAdmin.ts` | `server/tests/auth.test.ts`, `server/tests/productionApp.test.ts` | Public signup always assigns `fan`; startup admin bootstrap defaults to `false`. |
| **M2** | 12 | Always-live match `demo`, T20 2-innings simulation (≤3s/ball), persistent increasing `seq`, automatic match cycles, deterministic engine | **Complete** | `server/src/services/cricketEngine.ts`, `server/src/simulator/matchSimulator.ts`, `server/src/models/Match.ts`, `server/src/models/Ball.ts`, `server/src/services/matchSerializer.ts` | `server/tests/cricketEngine.test.ts`, `server/tests/simulatorCadence.test.ts`, `server/tests/transactions.test.ts`, `server/tests/compactStorage.test.ts` | Processing-aware `2500 ms` scheduler; compact v2 BSON storage with legacy v1 compatibility. |
| **M3** | 20 | Native WebSockets (`ws`), ordered reconnect replay (`since=seq`), no gaps/duplicates, 50 concurrent clients `< 1s`, heartbeat, backpressure | **Complete** | `server/src/websocket/wsHub.ts`, `client/src/hooks/useMatchStream.ts`, `client/src/services/websocket.ts`, `client/src/utils/matchEventReducer.ts` | `server/tests/websocket.test.ts`, `server/src/scripts/wsLoadTest.ts`, `client/tests/matchStream.test.ts` | Verified locally: `50/50` clients, `900/900` events, `0` missing/duplicate/out-of-order, `10/10` reconnects, max `12 ms`. |
| **M4** | 15 | Over-run predictions (`0-5`, `6-10`, `11+`), server-side locking, compound unique index, idempotent settlement (10/3/0 pts), realtime leaderboard | **Complete** | `server/src/models/Prediction.ts`, `server/src/services/prediction.service.ts`, `server/src/controllers/prediction.controller.ts`, `client/src/components/predictions/PredictionPanel.tsx`, `client/src/components/leaderboard/LeaderboardPanel.tsx` | `server/tests/predictions.test.ts`, `client/tests/predictionsAndLeaderboard.test.tsx`, `client/tests/brandingAndPolish.test.tsx` | Includes upcoming Over 1 eligibility during innings/cycle breaks; lock is process-local (single instance). |
| **M5** | 10 | Authenticated match chat, 5 msgs / 10s rate limit (`429`), AI moderation (`422`), safe fail-closed failure handling | **Complete** | `server/src/models/ChatMessage.ts`, `server/src/services/chat/chatService.ts`, `server/src/services/chat/rateLimiter.ts`, `server/src/services/ai/aiService.ts`, `client/src/components/chat/FanChatPanel.tsx` | `server/tests/chat.test.ts`, `server/tests/aiService.test.ts`, `client/tests/fanChat.test.tsx` | Persistent MongoDB daily moderation budget; deterministic prompt-injection filter + Gemini moderation. |
| **M6** | 18 | Non-blocking async AI ball commentary with deterministic fallback; grounded Ask the Match using verified DB facts and intent classification | **Partial** | `server/src/services/commentary/`, `server/src/services/ask/`, `server/src/services/ai/quotaManager.ts`, `client/src/components/ai/AskMatchPanel.tsx` | `server/tests/commentary.test.ts`, `server/tests/ask.test.ts`, `client/tests/askMatch.test.tsx` | **Ask the Match** uses genuine runtime Gemini inference + 10 whitelisted read-only tools + server-controlled factual rendering. **Ball commentary** uses 425 AI-authored deterministic templates (no per-ball runtime LLM call) to stay strictly within ₹0 Gemini free-tier quotas. |
| **M7** | 15 | Mobile-first dark UI (`#090E17`), accessibility, contrast, connection states, no horizontal overflow, testing, docs | **Complete** | `client/src/index.css`, `client/src/context/ThemeContext.tsx`, `client/src/components/`, `client/src/pages/`, `README.md`, `ARCHITECTURE.md`, `docs/` | `client/tests/stadiumTheme.test.tsx`, `client/tests/brandingAndPolish.test.tsx`, `client/tests/App.test.tsx`, `client/tests/matchHeroAndAnalytics.test.tsx` | Four accessible themes (default Stadium Midnight `#090E17`), original Broadcast Ball & team crests, 157/157 tests passing. |

---

## Gold Features

| ID | Requirement | Status | Source Files / Tests | Notes & Limitations |
|---|---|---|---|---|
| **G1** | Horizontal scaling across two independent WebSocket server instances using Redis Pub/Sub | **Not Implemented** | Audited in Phase 4F.1; documented in [ARCHITECTURE.md](../ARCHITECTURE.md) | Intentionally omitted to stay strictly within ₹0 hosting: two 24/7 Render Free services consume `~1,488 h/mo` (> `750 h` workspace cap), and `1.07M+` monthly deliveries exceed Upstash Free's `500k` command cap. |
| **G2** | AI Innings Summaries (three verified highlights for completed innings) | **Partial** | `server/src/services/summary/`, `server/src/models/InningsSummary.ts`, `client/src/components/summary/InningsSummaryPanel.tsx`, `server/tests/summary.test.ts`, `client/tests/inningsSummary.test.tsx` | Automatic summaries are **deterministic**; genuine **Gemini-enhanced** three-highlight summaries run on demand and are persisted for all users to conserve free-tier quota. |

---

## Bonus Features (30 Points)

| Feature | Status | Primary Source Files | Verification / Tests | Notes & Limitations |
|---|---|---|---|---|
| **Offline PWA Scorecard** | **Complete** | `client/public/manifest.webmanifest`, `client/public/sw.js`, `client/vite.config.ts`, `client/src/pwa/offlineSnapshotStore.ts`, `client/src/pwa/registerSw.ts`, `client/src/hooks/usePwaInstall.ts` | `client/tests/pwaOffline.test.tsx`, `server/tests/productionApp.test.ts` | Installable app with build-generated precache versioning, bounded public IndexedDB store (max 3 matches, max 20 recent balls), zero auth/API caching, and safe reconnect recovery. |
| **Voice-Based Ask the Match** | **Complete** | `client/src/hooks/useSpeechRecognition.ts`, `client/src/hooks/useSpeechSynthesis.ts`, `client/src/components/ai/AskMatchPanel.tsx` | `client/tests/voiceAsk.test.tsx` | Native browser `SpeechRecognition` (`en-IN` default, editable transcript, never auto-submits) + optional `speechSynthesis` read-aloud; zero extra backend/AI cost. |
| **Wicket Push Notifications** | **Complete** | `server/src/models/PushSubscription.ts`, `server/src/services/push/`, `server/src/controllers/push.controller.ts`, `server/src/routes/push.routes.ts`, `client/public/sw.js`, `client/src/hooks/usePushNotifications.ts` | `server/tests/pushNotifications.test.ts`, `client/tests/pushNotifications.test.tsx` | Real VAPID Web Push (`web-push` v4 ESM), SSRF-hardened host allowlist (FCM/WNS), atomic subscription limits (`3`/user, `25` global default), non-blocking post-commit dispatch, logout cleanup. |

---

## Summary Totals
- **Automated Test Baseline**: **157 / 157 passing** (`103` server + `54` client).
- **Production Dependency Audit**: `0` vulnerabilities (`npm audit --omit=dev`).
- **WebSocket Load Benchmark**: `50/50` clients, `900/900` events, `0` missing/duplicate/out-of-order, `10/10` reconnects, max `12 ms` latency.
