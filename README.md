# Krikbuzz Live

**Every ball. Every moment. Beyond the score.**

Krikbuzz Live is a real-time, AI-powered cricket match centre built with the MERN stack and TypeScript for Round 2 of the India AI Open.

## Current Status (Day 1 — December 22, 2026)

- [x] Day 0: Monorepo initialized, `/api/health`, `/api/status`, MongoDB Atlas, CI, docs
- [x] Day 1 (M1): JWT auth (`signup`, `login`, `me`), `fan`/`admin` RBAC, rate limiting, `seed:admin` script
- [x] Day 1 (M2): `Match` & `Ball` models, pure deterministic T20 scoring engine, serialized `demo` simulator (~2.5s/ball), Match & `/simulate` APIs
- [x] Day 1 Frontend: Live `demo` scoreboard & ball feed (temporary 2.5s TanStack Query polling; WebSockets on Day 2), Login, Signup, Admin controls, `/system-status`
- [ ] Day 2: Native WebSocket hub (`ws`), ordered replay, full live match centre UI
- [ ] Day 3: Predictions, leaderboard, fan chat, AI moderation
- [ ] Day 4: Async AI commentary, grounded Ask the Match, innings summaries
- [ ] Day 5: Full E2E/load tests, security review, production deployment

## Tech Stack

- **Frontend**: React 18, Vite, TypeScript, Tailwind CSS v4, Lucide React
- **Backend**: Node.js, Express, TypeScript, Mongoose, Zod, Helmet, CORS
- **Testing & Quality**: Vitest, Supertest, Testing Library, ESLint, Prettier, GitHub Actions

## Local Setup

### Prerequisites
- Node.js >= 20
- npm >= 10
- Optional: MongoDB Atlas connection string (server starts cleanly without it during Day 0)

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

## Documentation

- [ARCHITECTURE.md](./ARCHITECTURE.md) — System design, data model, replay & scaling strategy, deployment feasibility
- [docs/REQUIREMENTS.md](./docs/REQUIREMENTS.md) — Competition requirements & 5-day roadmap
- [docs/API.md](./docs/API.md) — API contracts
- [docs/AI_USAGE.md](./docs/AI_USAGE.md) — AI development log
