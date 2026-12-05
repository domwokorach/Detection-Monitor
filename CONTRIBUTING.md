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
cd frontend && npm ci
npm run lint && npm run typecheck
npm run test:coverage             # 90% statements, branches, functions and lines
npm run build
npx playwright install --with-deps   # once
npm run test:e2e                  # Chromium, Firefox, WebKit, Pixel 7, iPhone 14 (demo mode, no backend)
npm run test:a11y                 # axe-core, fails on critical or serious violations

# Component library
cd packages/ui && npm ci && npm run typecheck && npm run test:coverage && npm run build
```

## Workflow

1. Branch from `master` (`feat/...`, `fix/...`, `docs/...`, `chore/...`). `master` is protected: changes land through pull requests with every required check green and conversations resolved; direct pushes and force pushes are blocked.
2. Keep changes focused; add or update tests for behaviour changes. Coverage must stay at or above 90% on all four frontend metrics and on backend lines and branches; do not lower thresholds or exclude files to make a number pass.
3. Make sure the commands above pass. CI runs the same checks (see [docs/testing.md](docs/testing.md)).
4. Open a pull request describing what changed and why. Add a line to [CHANGELOG.md](CHANGELOG.md) under *Unreleased*.
5. Use [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `test:`, `docs:`, `chore:`; add `!` for breaking changes).

## Conventions

- Backend: business logic in `backend/app/services/`, routers stay thin. Ruff must pass.
- Frontend: TypeScript is `strict` with `noUnusedLocals`; `npm run typecheck`, `npm run lint` (zero warnings, includes `jsx-a11y`) and `npm run build` are the gates.
- Accessibility: new interactive UI needs an accessible name that contains its visible text, keyboard access and a visible focus state; run `npm run test:a11y` before opening the pull request.
- Never commit secrets. `.env` files are git-ignored; add new variables to `.env.example` with placeholder values only.

## Security

Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md), not in public issues.
