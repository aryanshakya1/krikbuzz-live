# Krikbuzz Live — API Contracts

All mandatory endpoints are non-negotiable and must preserve exact paths, methods, and required fields.

## Health & Status

### `GET /api/health` (Implemented — Dec 21)
Returns exact JSON contract:
```json
{
  "status": "ok"
}
```

### `GET /api/status` (Supplementary — Dec 21)
Reports honest server and database connectivity state:
```json
{
  "status": "ok",
  "service": "krikbuzz-live-server",
  "database": "connected | disconnected | not_configured",
  "uptimeSeconds": 42,
  "timestamp": "2026-12-21T17:30:00.000Z"
}
```

---

## Upcoming Mandatory Contracts (Scheduled for Dec 22–25)

- `POST /api/auth/signup` — `{"email","password","name"}` -> `{"token","user"}`
- `POST /api/auth/login` — `{"email","password"}` -> `{"token","user"}`
- `GET /api/matches`
- `GET /api/matches/:id/balls?since=seq` -> `{"balls":[...]}`
- `WS /ws?matchId=id&since=seq` -> `{"type":"ball","seq":123,...}`
- `POST /api/matches/:id/predictions` — `{"innings":1,"over":7,"bucket":"6-10"}`
- `GET /api/matches/:id/leaderboard`
- `POST /api/matches/:id/chat` — `{"text":"..."}`
- `POST /api/matches/:id/ask` — `{"question":"..."}` -> `{"answer":"..."}`
- `POST /api/matches/:id/simulate` (Admin only)

Detailed request/response schemas and over-numbering conventions will be documented as each milestone is implemented.
