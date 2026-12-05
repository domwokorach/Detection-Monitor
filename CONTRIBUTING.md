# Contributing

Thanks for taking an interest. This is a portfolio project using synthetic data; issues and pull requests are welcome.

## Setup

```bash
cp .env.example .env              # local development values only
docker compose up --build         # full stack, UI on http://localhost:8080
```

Individual parts:

```bash
# Backend (Python 3.12)
cd backend && python -m venv .venv && . .venv/bin/activate
pip install -r requirements-dev.txt
python -m pytest -q --cov --cov-report=json:coverage.json
python scripts/check_coverage.py coverage.json   # 90% lines and branches
ruff check app tests

# Frontend (Node 22)
cd frontend && npm ci && npm run test:coverage && npm run build
npm run test:e2e                  # Playwright, demo mode, needs `npx playwright install chromium` once

# Component library and Vue port
cd packages/ui && npm ci && npm run typecheck && npm run test:coverage && npm run build
cd frontend-vue && npm ci && npm run build
```

## Workflow

1. Branch from `master` (`feat/...`, `fix/...`, `docs/...`, `chore/...`).
2. Keep changes focused; add or update tests for behaviour changes.
3. Make sure the commands above pass. CI runs the same checks.
4. Open a pull request describing what changed and why. Add a line to [CHANGELOG.md](CHANGELOG.md) under *Unreleased*.

## Conventions

- Backend: business logic in `backend/app/services/`, routers stay thin. Ruff must pass.
- Frontend: TypeScript is `strict` with `noUnusedLocals`; `npm run build` is the type and unused-code gate.
- Never commit secrets. `.env` files are git-ignored; add new variables to `.env.example` with placeholder values only.
- Commit messages: short imperative summary line, optional body explaining why.

## Security

Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md), not in public issues.
