# Krikbuzz Live — API Contracts

All mandatory endpoints preserve exact paths, methods, and required fields.

## 1. Health & Status

### `GET /api/health`
Returns exact JSON contract:
```json
{
  "status": "ok"
}
```

### `GET /api/status` (Supplementary)
```json
{
  "status": "ok",
  "service": "krikbuzz-live-server",
  "database": "connected | disconnected | not_configured",
  "uptimeSeconds": 42,
  "timestamp": "2026-12-22T05:00:00.000Z"
}
```

---

## 2. Authentication & Roles (Implemented — Dec 22)

### `POST /api/auth/signup`
- Public endpoint; always creates `role: "fan"` (client-supplied `role` is ignored).
- Rate limited (`30` requests / 15 min in dev/prod).
- Request:
  ```json
  { "email": "fan@example.com", "password": "example-password", "name": "Example Fan" }
  ```
- Response (`201 Created`):
  ```json
  {
    "token": "JWT_TOKEN",
    "user": { "id": "...", "name": "Example Fan", "email": "fan@example.com", "role": "fan" }
  }
  ```
- Errors: `400` validation failure, `409` duplicate email.

### `POST /api/auth/login`
- Request:
  ```json
  { "email": "fan@example.com", "password": "example-password" }
  ```
- Response (`200 OK`):
  ```json
  {
    "token": "JWT_TOKEN",
    "user": { "id": "...", "name": "Example Fan", "email": "fan@example.com", "role": "fan" }
  }
  ```
- Errors: `400` validation failure, `401` invalid credentials.

### `GET /api/auth/me` (Supplementary)
- Header: `Authorization: Bearer <JWT_TOKEN>`
- Response (`200 OK`): `{ "user": { "id": "...", "name": "...", "email": "...", "role": "fan | admin" } }`
- Errors: `401` missing/invalid/expired token.

---

## 3. Matches & Deliveries (Implemented — Dec 22)

**Over-numbering convention**: `over` is **1-based** (`1` to `20`), matching T20 over display and prediction over numbers. `deliveryNumber` is 1-based within that over (including wides/no-balls). `overs` string on scoreboard uses `completedOvers.ballsInOver` (e.g., `86` legal balls = `"14.2"`). On the frontend, ball-by-ball feed entries format deliveries using conventional cricket notation (`(over - 1).legalBallInOver`, e.g., `over: 6`, `legalBalls: 32` renders as `Ov 5.2` to match `(5.2 ov)` on the scoreboard).

### `GET /api/matches`
- Returns all available matches (`demo`) with current committed scoreboard:
  ```json
  {
    "matches": [
      {
        "matchId": "demo",
        "cycle": 1,
        "format": "T20",
        "currentInnings": 1,
        "totalRuns": 42,
        "wickets": 1,
        "legalBalls": 26,
        "overs": "4.2",
        "runRate": 9.69,
        "requiredRunRate": null,
        "striker": "R. Sharma",
        "nonStriker": "S. Yadav",
        "currentBowler": "M. Siraj",
        "freeHit": false,
        "target": null,
        "status": "live",
        "result": null,
        "lastSeq": 27
      }
    ]
  }
  ```

### `GET /api/matches/:id` (Supplementary)
- Returns `{ "match": { ... } }` or `404` if `:id` does not exist.

### `GET /api/matches/:id/balls?since=seq`
- `since`: optional non-negative integer (`0` when omitted, returning all committed deliveries from `seq > 0`).
- Returns every committed delivery after `since` sorted by `seq` ascending across all match cycles (never silently truncated):
  ```json
  {
    "balls": [
      {
        "matchId": "demo",
        "cycle": 1,
        "seq": 1,
        "innings": 1,
        "over": 1,
        "deliveryNumber": 1,
        "batter": "R. Sharma",
        "bowler": "M. Lomror",
        "battingRuns": 4,
        "extras": 0,
        "extraType": "none",
        "isLegal": true,
        "isFreeHit": false,
        "wicket": { "isWicket": false, "kind": null, "playerOut": null },
        "scoreSnapshot": {
          "runs": 4,
          "wickets": 0,
          "legalBalls": 1,
          "overs": "0.1",
          "runRate": 24,
          "requiredRunRate": null,
          "target": null
        }
      }
    ]
  }
  ```
- Errors: `400` invalid `since`, `404` unknown match ID.

### `GET /api/matches/:id/balls/history` (Supplementary — Dec 22)
Bounded backward pagination for older deliveries (preserves `GET /api/matches/:id/balls?since=seq` untouched):
- Query parameters: `beforeSeq` (required positive int), `limit` (`1..50`, default `20`), optional `cycle` (positive int), optional `innings` (`1 | 2`).
- Response (`200 OK`): `{ "balls": [ ...CanonicalBall ascending... ], "hasMore": true | false }`

### `GET /api/matches/:id/snapshot` (Supplementary — Dec 22)
Returns a consistent bootstrap snapshot for the Match Centre (`snapshotSeq === match.lastSeq`), including current-cycle analytics and the last 30 deliveries:
```json
{
  "match": { "...": "FormattedMatch" },
  "snapshotSeq": 123,
  "recentBalls": [ { "...": "CanonicalBall" } ],
  "analytics": {
    "cycle": 1,
    "innings": [
      {
        "innings": 1,
        "overs": [ { "over": 1, "runs": 8, "cumulativeRuns": 8, "wickets": 0, "legalBalls": 6, "extras": 0, "boundaries": 1 } ],
        "totalBoundaries": 4,
        "totalFours": 3,
        "totalSixes": 1,
        "dotBalls": 10,
        "legalBalls": 30,
        "dotBallPercentage": 33.3,
        "extras": 2,
        "wickets": 1
      }
    ]
  }
}
```

### `POST /api/matches/:id/predictions` (Implemented — Dec 23)
Requires `Authorization: Bearer <JWT_TOKEN>` with `role: "fan"`.
- Request:
  ```json
  { "innings": 1, "over": 5, "bucket": "6-10" }
  ```
- Accepted `bucket` values: `"0-5"`, `"6-10"`, `"11+"`.
- Response (`201 Created`): `{ "prediction": { "id", "matchId", "cycle", "innings", "over", "bucket", "status": "pending", "actualRuns": null, "actualBucket": null, "points": 0, "settledAt": null, "createdAt" } }`
- Errors: `400` invalid input, `401` unauthenticated, `403` non-fan (`admin`), `404` unknown match, `409` duplicate prediction or over locked/ineligible.

### `GET /api/matches/:id/predictions/me` (Supplementary — Dec 23)
Requires `Authorization: Bearer <JWT_TOKEN>`. Returns up to 50 of the authenticated fan's predictions for the active cycle along with `eligibleOver`, `currentOver`, and `currentOverStarted`.

### `GET /api/matches/:id/leaderboard` (Implemented — Dec 23)
Public endpoint returning deterministic leaderboard rankings across all settled predictions for `:id`:
```json
{
  "matchId": "demo",
  "leaderboard": [
    {
      "rank": 1,
      "userId": "...",
      "name": "Aarav",
      "totalPoints": 20,
      "correctPredictions": 2,
      "adjacentPredictions": 0,
      "settledPredictions": 2
    }
  ]
}
```

### `POST /api/matches/:id/chat` (Implemented — Dec 24)
Requires `Authorization: Bearer <JWT_TOKEN>` with `role: "fan"`.
- Request: `{ "text": "What a brilliant six!" }` (max 280 Unicode code points).
- Rate limit: max 5 attempts per 10 seconds per authenticated fan across all matches (`429` with `Retry-After` header).
- Moderation: deterministic spam/abuse pre-filter + Gemini AI moderation (`gemini-3.1-flash-lite`, fail-closed).
- Response (`201 Created`): `{ "message": { "id", "matchId", "userId", "displayName", "text", "createdAt" } }`
- Errors: `400` invalid/empty/oversized, `401` unauthenticated, `403` non-fan (`admin`), `404` unknown match, `422` abusive/prohibited content, `429` rate limit or quota exceeded, `503` AI moderation unavailable.

### `GET /api/matches/:id/chat` (Supplementary — Dec 24)
Public endpoint returning paginated public chat history in ascending chronological order.
- Query params: `limit` (default `30`, max `50`), `before` (cursor `${createdAt.toISOString()}::${_id}`).
- Response (`200 OK`): `{ "matchId": "demo", "messages": [...], "nextCursor": "..." | null, "hasMore": boolean }`

### `POST /api/matches/:id/ask` (Implemented — Dec 24)
Authenticated grounded Q&A endpoint (`fan` and `admin` roles permitted).
- Headers: `Authorization: Bearer <JWT_TOKEN>`
- Request body: `{ "question": "Who has scored the most runs?" }` (1–500 chars after normalization)
- Response (`200 OK`):
```json
{
  "answer": "...",
  "sources": ["Innings 1 Scorecard"],
  "asOfSeq": 42,
  "cycle": 1,
  "innings": 1,
  "asOfOvers": "7.0",
  "cached": false,
  "answerMode": "gemini_grounded"
}
```
- `answerMode`: `"gemini_grounded"` | `"deterministic_fallback"` | `"safe_refusal"`.
- Grounding & deadline: overall AI deadline (`ASK_OVERALL_DEADLINE_MS`, default `12000` ms) bounds both intent resolution and answer planning, falling back deterministically without inventing stats; refusals use enum `refusalCode` mapped to server-owned messages; `"last over"` queries the last completed over while `"current over"` queries the in-progress over.
- Errors: `400` invalid question, `401` unauthenticated, `404` match not found, `429` per-user rate limit (`5/60s`, with `Retry-After`) or daily user/global Q&A quota exceeded.

### `GET /api/matches/:id/innings/:innings/summary` (Implemented — Dec 24)
Public endpoint returning a 3-highlight summary for a completed innings (`0` Gemini calls).
- Query params: optional `?cycle=5` (defaults to current cycle).
- Response (`200 OK`): `{ matchId, cycle, innings, finalSeq, team, bowlingTeam, score: { runs, wickets, overs, runRate }, target, result, highlights: [{ id, title, text, source }, ...], summaryMode: "gemini_grounded" | "deterministic_fallback", summaryStyle, cached }`.
- Errors: `400` invalid innings/cycle, `404` unknown match or missing historical innings, `409` innings still in progress.

### `POST /api/matches/:id/innings/:innings/summary/generate` (Implemented — Dec 24)
Authenticated endpoint (`requireAuth`) that generates and persists Gemini highlight rankings (`purpose: 'summary'`) for a completed innings, or returns the persisted cache hit (`cached: true`).
- Headers: `Authorization: Bearer <JWT_TOKEN>`
- Body/Query: optional `{ "cycle": 5 }` or `?cycle=5`.
- Errors: `400`, `401`, `404`, `409` (in progress), `429` (`3/60s` rate limit with `Retry-After` or `5/day` user summary budget exceeded).

### `POST /api/matches/:id/simulate` (Admin only)
- Headers: `Authorization: Bearer <ADMIN_JWT_TOKEN>`
- Triggers one serialized step on the match simulator (optionally accepts `{ battingRuns, extraType, wicket }`).
- Response (`200 OK`): `{ "match": { ... }, "ball": { ... } | null, "phaseTransitioned": false }`
- Errors: `401` unauthenticated, `403` non-admin (`fan`), `404` unknown match ID.

---

## 4. Native WebSocket Streaming (Implemented — Dec 22)

### `WS /ws?matchId=demo&since=seq`
- Publicly subscribable for `demo` without JWT.
- `since` defaults to `0` when omitted; must be a non-negative safe integer.
- **Handshake & Close Codes**:
  - Unknown upgrade path -> `HTTP/1.1 404 Not Found`
  - Disallowed `Origin` -> `HTTP/1.1 403 Forbidden`
  - Missing `matchId`, invalid `since`, or slow-consumer backpressure (> 1 MB buffered / > 500 live-buffer items) -> WS close `1008`
  - Unknown `matchId` -> WS close `4004`
  - Sequence gap detected during live streaming -> WS close `4009` (client reconnects from `lastSeq`)
  - Server shutdown -> WS close `1001`
- **Messages**:
  - Ball delivery (replay & live):
    ```json
    {
      "type": "ball",
      "seq": 124,
      "matchId": "demo",
      "cycle": 1,
      "innings": 1,
      "over": 1,
      "deliveryNumber": 1,
      "batter": "R. Sharma",
      "bowler": "M. Lomror",
      "battingRuns": 4,
      "extras": 0,
      "extraType": "none",
      "isLegal": true,
      "isFreeHit": false,
      "wicket": { "isWicket": false, "kind": null, "playerOut": null },
      "scoreSnapshot": { "runs": 4, "wickets": 0, "legalBalls": 1, "overs": "0.1", "runRate": 24, "requiredRunRate": null, "target": null },
      "commentary": "FOUR! R. Sharma hits a boundary off M. Lomror. Score 4/0 (0.1 ov).",
      "createdAt": "2026-12-22T11:30:00.000Z"
    }
    ```
    Live broadcasts also include `committedAt` (server commit epoch ms) and authoritative `match` state.
  - Replay-to-live sync confirmation:
    `{ "type": "sync", "matchId": "demo", "lastSeq": 124, "replayedCount": 2, "match": { ... } }`
  - Innings / cycle phase transition:
    `{ "type": "match_state", "match": { ... } }`
  - Real-time leaderboard update after committed over settlement:
    `{ "type": "leaderboard", "matchId": "demo", "leaderboard": [ ...LeaderboardEntry ] }` *(never carries a ball `seq`)*
  - Real-time moderated fan chat broadcast:
    `{ "type": "chat", "matchId": "demo", "message": { "id": "...", "matchId": "demo", "userId": "...", "displayName": "...", "text": "...", "createdAt": "..." } }` *(never carries a ball `seq`)*

---

## 5. Fan Chat, Grounded Ask AI & Innings Summaries (Implemented)

### `GET /api/matches/:id/chat?before=<cursor>&limit=30` *(Public)*
- Returns paginated approved chat messages (`messages`, `nextCursor`, `hasMore`).

### `POST /api/matches/:id/chat` *(Authenticated, `fan` role only)*
- Rate limit: **`5` requests / `10 s`** per user (`HTTP 429`).
- Daily moderation budget: `60`/user/day (Pacific Time reset, persisted in MongoDB).
- Request: `{ "text": "What a brilliant six!" }` (`1–280` chars)
- Response (`201 Created`): `{ "message": { "id": "...", "matchId": "demo", "userId": "...", "displayName": "...", "text": "...", "createdAt": "..." } }`
- Errors: `400` invalid input, `401` unauthenticated, `403` non-fan role, `404` unknown match, `422` rejected by safety/prompt-injection/AI moderation, `429` rate limit/daily budget, `503` AI moderation unavailable (fail-closed).

### `POST /api/matches/:id/ask` *(Authenticated)*
- Rate limit: `5` requests / `60 s` per user (`ASK_RATE_LIMIT_MAX`), daily budget `20`/user/day.
- Request: `{ "question": "Who has scored the most runs?" }`
- Response (`200 OK`): `{ "answer": "...", "sources": [...], "asOfSeq": 124, "cycle": 1, "innings": 1, "asOfOvers": "10.2", "cached": false, "answerMode": "gemini_grounded | deterministic_fallback | safe_refusal" }`
- Errors: `400` invalid question, `401` unauthenticated, `404` unknown match, `429` rate limit/budget.

### `GET /api/matches/:id/innings/:innings/summary?cycle=<optional>` *(Public)*
- Returns deterministic or persisted Gemini-enhanced 3-highlight summary for a completed innings (`innings`: `1` or `2`).
- Errors: `400` invalid innings/cycle, `404` innings not completed or not found.

### `POST /api/matches/:id/innings/:innings/summary/generate` *(Authenticated)*
- Rate limit: `3` requests / `60 s` per user, daily budget `5`/user/day.
- Request body (optional): `{ "cycle": 1 }`
- Enhances and persists Gemini-ranked 3 verified highlights for the completed innings.

---

## 6. Web Push Notification Endpoints (Phase 4E)

- `GET /api/push/config` *(public)*
  - Response `200`: `{ "enabled": boolean, "publicKey": string | null }` (never exposes `VAPID_PRIVATE_KEY` or `VAPID_SUBJECT`)
- `GET /api/push/status?matchId=demo&endpoint=<optional>` *(Authenticated)*
  - Response `200`: `{ "subscribed": boolean, "endpointRegisteredForUser": boolean, "subscriptionCount": number }`
- `POST /api/push/subscribe` *(Authenticated, rate-limited: `20` / `15 min`)*
  - Body: `{ "matchId": "demo", "subscription": { "endpoint": string, "expirationTime"?: number | null, "keys": { "p256dh": string, "auth": string } } }`
  - Responses: `201` `{ "subscribed": true, "matchId": "demo" }`, `400` invalid endpoint/keys, `401` unauthenticated, `404` unknown match, `409` endpoint belongs to another user or per-user limit (`3`) reached, `429` rate limit, `503` push disabled or global capacity (`25` default, configurable up to `500`) reached.
- `POST /api/push/unsubscribe` *(Authenticated, rate-limited: `20` / `15 min`)*
  - Body: `{ "endpoint": string }`
  - Response `200`: `{ "removed": boolean }`
