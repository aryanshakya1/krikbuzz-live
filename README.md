# Krikbuzz Live

**Every ball. Every moment. Beyond the score.**

Krikbuzz Live is a real-time, AI-powered cricket match centre built with the MERN stack and TypeScript for Round 2 of the India AI Open.

## Current Status (Day 0 — December 21, 2026)

- [x] Monorepo initialized (`client/` and `server/` npm workspaces)
- [x] Express + TypeScript backend with `GET /api/health` (`{"status":"ok"}`) and `GET /api/status`
- [x] Graceful MongoDB connection helper (honest status reporting when `MONGODB_URI` is unset)
- [x] React + Vite + Tailwind CSS v4 frontend displaying live backend connectivity status
- [x] Vitest + Supertest + React Testing Library + ESLint + Prettier + GitHub Actions CI
- [x] Architecture & free deployment feasibility documented in [ARCHITECTURE.md](./ARCHITECTURE.md)
- [ ] Day 1: Auth, DB models, cricket engine, persistent simulator
- [ ] Day 2: Native WebSocket hub (`ws`), ordered replay, live match centre UI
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

### 3. Run development servers
Starts both backend (`http://localhost:4000`) and frontend (`http://localhost:5173` with `/api` proxy):
```bash
npm run dev
```

### 4. Run tests, lint, typecheck, and build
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
