# Krikbuzz Live — Competition Requirements

## Competition Context
- **Event**: India AI Open — Round 2
- **Deadline**: December 27, 2026, 11:59 PM IST
- **Evaluation**: 50% working deployed project, 50% 20-minute technical AI walkthrough.
- **Availability**: Publicly deployed and running independently until January 31, 2027.

## Scoring Breakdown (130 Points)
| Category | Max Points |
| --- | --- |
| Authentication & Roles (M1) | 10 |
| Live Feed & Data Model (M2) | 12 |
| Realtime WebSockets (M3) | 20 |
| Predictions & Leaderboard (M4) | 15 |
| Fan Chat (M5) | 10 |
| AI Features (M6) | 18 |
| Engineering, Testing, Docs & UX (M7) | 15 |
| Bonus Features | 30 |

## Mandatory Requirements Summary
- **M1**: Signup/login, JWT Bearer auth, `fan` and `admin` roles, bcryptjs hashing, no privilege escalation, admin seed script.
- **M2**: Always-live match `demo`, T20 2-innings simulation (~2.5s/ball), persistent increasing `seq`, automatic match cycles, deterministic engine.
- **M3**: Native WebSockets (`ws`), ordered reconnect replay (`since=seq`), no gaps/duplicates, 50 concurrent clients < 1s delivery, heartbeat, backpressure.
- **M4**: Over-run predictions (`0-5`, `6-10`, `11+`), server-side locking, compound unique index, idempotent settlement (10/3/0 pts), realtime leaderboard.
- **M5**: Authenticated match chat, 5 msgs / 10s rate limit (HTTP 429), AI moderation (HTTP 422), safe failure handling.
- **M6**: Non-blocking async AI ball commentary with deterministic fallback; grounded Ask the Match using verified DB facts and intent classification (no LLM-generated DB queries).
- **M7**: Mobile-first dark UI (`#090E17`), accessibility, contrast, connection states, no horizontal overflow.

## 5-Day Schedule
- **Dec 21 (Day 0)**: Initialization, monorepo, health endpoint, docs, deployment feasibility.
- **Dec 22 (Day 1)**: Auth, DB models, cricket engine, persistent simulator, match APIs, unit tests.
- **Dec 23 (Day 2)**: Native WebSocket hub, ordered replay, match centre UI, 50-client load test, initial deploy.
- **Dec 24 (Day 3)**: Predictions, locking, leaderboard, fan chat, rate limiting, AI moderation, concurrency tests.
- **Dec 25 (Day 4)**: Async AI commentary, grounded Ask the Match, AI innings summaries, bonus features.
- **Dec 26 (Day 5)**: Full test suite, security review, UI polish, accessibility, production deploy, walkthrough prep.
- **Dec 27**: Final verification and submission.
