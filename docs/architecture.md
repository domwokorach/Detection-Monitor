# Architecture

Detection Monitor is a three-part system: a FastAPI backend with a background worker, a React single-page application, and a PostgreSQL database. Redis is an optional latency optimisation. All data in the repository is synthetic.

```
 Browser (React SPA, nginx)
        |  HTTPS / JSON  (/api/*)
        v
 FastAPI API  ---------------->  PostgreSQL  <----------------  Worker
 (backend/app)   writes txn +    (source of     polls outbox,   (python -m app.worker)
                 outbox event    truth)         screens events
        |                                              ^
        +---- Redis LPUSH wakeup ---------------------+  (BLPOP; polling is the fallback)
```

## Components

| Path | Responsibility |
|---|---|
| `backend/app/main.py` | App factory, CORS, router registration, `/api/health` |
| `backend/app/api.py`, `register_api.py`, `watchlist_api.py` | HTTP routers: core API, investigation register, watchlist |
| `backend/app/models.py`, `schemas.py`, `db.py` | SQLAlchemy models, Pydantic schemas, session management |
| `backend/app/security.py` | Argon2 password hashing, JWT issue/verify/revoke, role checks |
| `backend/app/services/` | Business logic, kept out of the routers: `rules.py` and `screening.py` (rule engine), `audit.py` (hash-chained audit trail), `investigation.py`, `register.py`, `watchlist.py`, plus the TrueLayer and Logo.dev integrations |
| `backend/app/worker.py` | Outbox consumer: drains `outbox_events` under a database lock, so processing survives Redis outages |
| `backend/app/seed.py` | Synthetic demo data (enabled by `SEED_DEMO=1`) |
| `frontend/` | Primary React 19 + TypeScript UI (Vite, Tailwind, shadcn-style components). `src/pages` hold routes, `src/components` UI, `src/services` API/demo clients, `src/lib` pure logic. Covered by Vitest component, integration and unit tests (90% enforced) and Playwright end-to-end and axe-core accessibility tests; see [testing.md](testing.md) |
| `packages/ui/` | Small published React component library with its own tests |
| `data-experiments/` | Stand-alone data-visualisation experiments; not imported by the app |

## Key design decisions

- **Transactional outbox.** Ingesting a transaction writes the transaction and an outbox event in one database transaction. The worker screens events afterwards, so a crash cannot lose a screening. Redis only wakes the worker sooner.
- **Tamper-evident audit trail.** Audit events are chained by hash (`audit_events`, `audit_head`), so alteration of history is detectable.
- **Server-side authorisation.** Roles (`analyst`, `admin`) are enforced in the API, never trusted from the client.
- **Demo mode.** The frontend can run entirely against in-browser simulated data (`src/services/demo.ts`), which the Playwright smoke tests and the Vercel deployment use.

## Deployment

- **Local / evaluation:** `docker compose up --build` starts Postgres, Redis, API, worker and the nginx-served frontend. See the README.
- **Vercel:** `vercel.json` defines two services (backend, frontend).
- **Images:** `.github/workflows/publish-packages.yml` builds, scans (Trivy) and publishes the API and web images to GHCR on version tags.

See also [SECURITY.md](../SECURITY.md), [risk.md](risk.md), [rules.md](rules.md) and [policy.md](policy.md).
