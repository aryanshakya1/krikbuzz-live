# AGENTS.md — Krikbuzz Live Project Instructions

## Core Rules
- **Project**: Krikbuzz Live — A Live Cricket Match Centre with AI (India AI Open Round 2).
- **Stack**: MERN + TypeScript (`client/` React + Vite + Tailwind, `server/` Express + Mongoose + `ws`).
- **Incremental Milestones**: Never implement future milestones without explicit user approval.
- **No Fake Data**: Never fabricate live scores, test results, database connectivity, or AI coverage.
- **Exact API Contracts**: Never rename or alter mandatory endpoints, request fields, or WebSocket message types.

## Architecture & Code Standards
- Modular monolith: keep controllers thin, put business logic in services.
- Separate `server/src/app.ts` from `server/src/index.ts` so integration tests run without starting the simulator.
- Strict TypeScript across both workspaces.
- Validate all external inputs with Zod.
- Never commit `.env`, credentials, `node_modules`, or `dist`.
- Maintain `docs/AI_USAGE.md` with honest, timestamped entries for every development session.

## Verification Checklist
Before completing any milestone:
1. Run `npm test`
2. Run `npm run lint`
3. Run `npm run typecheck`
4. Run `npm run build`
5. Report actual observed results only.
