# Contributing to Detection Monitor

Thank you for helping improve Detection Monitor. This repository is a development-only portfolio project built with synthetic data. Bug reports, documentation improvements, tests and focused code changes are welcome.

Before contributing, read the [README](README.md), [architecture guide](docs/architecture.md), [test strategy](docs/testing.md), [accessibility status](docs/accessibility.md) and [security policy](SECURITY.md). Report vulnerabilities through the private process in `SECURITY.md`; do not open a public issue for a suspected vulnerability.

## Ways to contribute

- Report a reproducible bug or accessibility barrier.
- Propose a feature or architecture change before investing in a large implementation.
- Improve tests, documentation, error handling, performance or security.
- Fix a focused issue without changing unrelated behavior.

Search existing issues and pull requests first. For a bug, include the affected version or commit, operating system, browser or runtime, exact reproduction steps, expected and actual behavior, and sanitized logs or screenshots. Never include credentials, tokens, personal data or production financial data.

## Prerequisites

Use the versions exercised by CI:

- Git and a GitHub account.
- Docker Engine with Docker Compose v2 for the full stack and Compose validation.
- Python 3.12 for backend development.
- Node.js 22 and npm for the frontend and component library.
- Playwright's supported operating-system dependencies for browser tests.

The application uses PostgreSQL 16 and Redis 7 when run through Compose. Backend tests use isolated SQLite databases. No global Python or npm package installation is required.

## Clone and configure

Fork the repository when you do not have write access, then clone your fork. Contributors with write access may clone the upstream repository directly.

```bash
git clone https://github.com/<your-github-user>/Detection-Monitor.git detection-monitor
cd detection-monitor
git remote add upstream https://github.com/domwokorach/Detection-Monitor.git
cp .env.example .env
```

Replace the development-only credentials in `.env` with fresh local values before exposing any service. `.env`, `.env.local` and database files are ignored by Git. Before committing, check staged content with `git diff --cached` and scan it for secrets.

### Environment variables

The root `.env` is consumed by Docker Compose. A directly launched backend reads variables from the process environment; it does not automatically load the root `.env`. The frontend's Vite server loads `frontend/.env.local` when present.

| Variable | Consumer | Purpose |
| --- | --- | --- |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | Compose | PostgreSQL credentials used to construct `DATABASE_URL` |
| `DATABASE_URL` | Backend | SQLAlchemy connection string; defaults to local SQLite outside Compose |
| `REDIS_URL`, `NOTIFY_REDIS` | Backend and worker | Optional worker wake-up/cache connection and notification toggle; PostgreSQL remains the durable queue |
| `JWT_SECRET`, `JWT_TTL_MINUTES` | Backend | Token signing secret and lifetime; use at least 32 random bytes for any exposed environment |
| `DEMO_ADMIN_PASSWORD`, `DEMO_ANALYST_PASSWORD` | Demo seeding | Development-only seeded account passwords |
| `ALERT_THRESHOLD` | Backend | Minimum score that creates an alert |
| `CORS_ORIGIN` | Backend | Permitted browser origin for direct local development |
| `EXPORT_ROLES`, `EXPORT_ASYNC_THRESHOLD`, `EXPORT_TTL_SECONDS`, `EXPORT_DIR` | Backend | Investigation export authorization, sizing, retention and storage |
| `TRUELAYER_CLIENT_ID`, `TRUELAYER_CLIENT_SECRET`, `TRUELAYER_REDIRECT_URI`, `TRUELAYER_API_URL`, `TRUELAYER_AUTH_URL` | Backend | Optional TrueLayer sandbox integration; keep the client secret server-side |
| `LOGO_DEV_SECRET_KEY`, `LOGO_DEV_API_URL` | Backend | Optional Logo.dev brand search and endpoint; never expose the secret to Vite |
| `VITE_LOGO_DEV_PUBLISHABLE_KEY` | Frontend | Optional public browser key; safe to expose and baked into a production build |

Use placeholders, not working secrets, when documenting a new variable. Add a safe example to the appropriate `.env.example`, document its purpose and update the Compose configuration if containers require it. Do not put a server secret in a `VITE_` variable because Vite exposes those values to browser code.

## Run the project

### Full stack with Docker

```bash
docker compose config --quiet
docker compose up --build
```

Compose starts PostgreSQL, Redis, the FastAPI service, the screening worker and the Nginx-served React application. Open the UI at <http://localhost:8080>, OpenAPI at <http://localhost:8000/docs> and the health endpoint at <http://localhost:8000/api/health>.

Stop the stack without deleting the database volume:

```bash
docker compose down
```

`docker compose down -v` also deletes local database data and should only be used deliberately.

### Backend without Docker

```bash
cd backend
python -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
python -m pip install -r requirements-dev.txt
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

The default database is `backend/fraud.db`. Start `python -m app.worker` in a second activated shell when exercising asynchronous screening. Set `SEED_DEMO=1` in the API shell if you intentionally want synthetic demo records created at API startup.

On Windows PowerShell, activate the environment with `.venv\Scripts\Activate.ps1`.

### Frontend

```bash
cd frontend
npm ci
npm run dev
```

The Vite server is available at <http://localhost:5173> and proxies `/api` to <http://localhost:8000>. Use `npm ci`, rather than `npm install`, when verifying a change against the committed lockfile.

### Component library

```bash
cd packages/ui
npm ci
npm run build
```

## Architecture and repository layout

Detection Monitor is a React single-page application backed by FastAPI, PostgreSQL and a background screening worker. The API writes transactions and outbox events atomically. The worker locks and screens outbox records; Redis only provides a best-effort wake-up signal. See [docs/architecture.md](docs/architecture.md) for the data flow and design decisions.

| Path | Responsibility |
| --- | --- |
| `backend/app/` | FastAPI routes, SQLAlchemy models, schemas, security, services, integrations and worker |
| `backend/tests/` | pytest API, service, integration-boundary and workflow tests |
| `frontend/src/` | React application: routed pages, components, hooks, services and pure utilities |
| `frontend/e2e/` | Playwright end-to-end, responsive and axe-core accessibility suites |
| `packages/ui/` | Reusable React component package with independent types, tests and build |
| `docs/` | Architecture, design, testing, accessibility, risk, policy and operational guidance |
| `data-experiments/` | Stand-alone visualisation experiments not imported by the application |
| `.github/workflows/` | CI, security checks and version-tagged container publication |
| `compose.yaml` | Local PostgreSQL, Redis, API, worker and web stack |

Keep HTTP routers thin and place backend business logic in `backend/app/services/`. In the frontend, keep server/demo access behind services, share reusable behavior through hooks or components, and avoid duplicating domain logic across pages.

## Code quality and security

- Prefer small, cohesive functions and modules. Apply SOLID and DRY principles where they improve clarity; do not introduce abstraction without a concrete reuse or maintenance benefit.
- Follow existing naming: `snake_case` for Python modules, functions and variables; `PascalCase` for React components and TypeScript types; `camelCase` for TypeScript functions and variables.
- Preserve strict TypeScript type checking. Avoid `any`; narrow `unknown`, validate untrusted input at boundaries and handle network, database and parsing failures explicitly.
- Keep authentication and authorization decisions on the server. Validate inputs, use SQLAlchemy parameterization, escape output through the framework and avoid logging secrets or sensitive data.
- Do not add a dependency when the platform or an existing dependency already solves the problem. Explain necessary runtime dependencies in the pull request and commit lockfile changes.
- Remove unused code and imports. Do not commit generated build output, local databases, coverage reports, Playwright artifacts or temporary debugging files.
- Never hardcode credentials, access tokens, private keys or real customer data. Revoke and rotate a secret immediately if it is exposed, even if the commit is later removed.

### Formatting and static analysis

The repository uses `.editorconfig` for whitespace, Ruff for Python linting, and ESLint for TypeScript/React, including `react-hooks` and `jsx-a11y`. TypeScript builds run in strict mode and reject unused locals. There is currently no repository Prettier command or enforced Python formatter; do not claim a formatting check that does not exist. Match the surrounding style and keep formatting-only changes out of functional commits.

```bash
(cd backend && ruff check app tests)
(cd frontend && npm run lint && npm run typecheck)
(cd packages/ui && npm run typecheck)
```

## Testing requirements

Every behavior change needs tests at the lowest useful layer plus a higher-level regression test when users or service boundaries are affected. Tests must be deterministic: mock external HTTP calls, use isolated data, assert behavior instead of implementation details and never depend on a production service.

| Test area | Existing tools and scope | Command |
| --- | --- | --- |
| Backend unit, API and integration-boundary tests | pytest, FastAPI/httpx, isolated SQLite; includes rules, workflows, worker, audit and mocked integrations | `cd backend && python -m pytest -q` |
| Frontend unit, component and integration tests | Vitest, React Testing Library, User Event, jest-dom, jsdom and MSW | `cd frontend && npm test` |
| Component library | Vitest and React Testing Library | `cd packages/ui && npm test` |
| End-to-end and smoke/regression journeys | Playwright against demo mode and deterministic API stubs on all five browser/device projects | `cd frontend && npm run test:e2e` |
| Cross-browser | Chromium, Firefox and WebKit projects | `cd frontend && npx playwright test --project=chromium` (replace project as needed) |
| Responsive/mobile | Pixel 7 and iPhone 14 emulation plus responsive assertions | `cd frontend && npx playwright test --project=mobile-chrome --project=mobile-safari` |
| Automated accessibility | `@axe-core/playwright` and dedicated keyboard/focus/reflow assertions on Chromium and mobile Chrome | `cd frontend && npm run test:a11y` |

The E2E and accessibility scripts mirror CI: E2E excludes the `@a11y` group on all five projects, while accessibility runs that group on Chromium and mobile Chrome. Playwright uses the Vite demo backend and stubbed `/api` responses; it is not a browser test of the live PostgreSQL-backed Compose stack. Backend tests use SQLite and do not prove PostgreSQL concurrency behavior. Perform an integration-environment check for changes to SQL locking, container networking, persistence or startup ordering.

There is no dedicated load-testing framework in this repository. For performance-sensitive changes, include a reproducible before/after measurement, dataset, hardware/runtime context and acceptance criterion in the pull request. Do not replace correctness tests with a microbenchmark.

### Coverage

The minimum target is **90%**:

- Backend: at least 90% line/statement coverage and 90% branch coverage.
- Frontend: at least 90% statements, branches, functions and lines.
- Component library: at least 90% statements, branches, functions and lines.

Generate reports with:

```bash
# Backend: terminal, JSON, XML and browsable HTML reports
(cd backend && python -m pytest -q --cov --cov-report=term \
  --cov-report=json:coverage.json --cov-report=xml:coverage.xml \
  --cov-report=html:htmlcov && python scripts/check_coverage.py coverage.json)

# Frontend: terminal, JSON, LCOV and HTML reports
(cd frontend && npm run test:coverage)
# Open coverage/index.html in a browser.

# Component library: terminal, JSON summary and LCOV reports
(cd packages/ui && npm run test:coverage)
```

Coverage is a regression guard, not a substitute for useful assertions. Do not add meaningless tests, exclude first-party runtime code, lower thresholds, ignore branches or bypass a failing test to inflate a number. Any justified coverage exclusion requires an explicit configuration change and explanation in the pull request.

### Accessibility

The target is WCAG 2.2 AA; the project does **not** claim full conformance. Automated checks cover only part of WCAG, and the manual gaps are recorded in [docs/accessibility.md](docs/accessibility.md).

For user-interface changes:

- Use semantic HTML and native controls before ARIA.
- Support keyboard-only operation, logical focus order, visible focus and focus restoration after dialogs.
- Give controls accessible names that include their visible labels and associate form errors and help text programmatically.
- Preserve sufficient color contrast, reduced-motion behavior, zoom/reflow and touch-target behavior.
- Provide text alternatives for charts, maps and status conveyed visually.
- Run ESLint and axe-core, then manually test keyboard navigation, relevant zoom/reflow states and at least one appropriate screen reader when the change affects interaction or announcements.

Record manual test combinations and results in the pull request. A passing axe run is not evidence of complete WCAG compliance.

### Security and deployment validation

Run dependency audits for dependency changes:

```bash
python -m pip install pip-audit
pip-audit -r backend/requirements.txt

cd frontend && npm audit --audit-level=high
cd ../packages/ui && npm audit --audit-level=high
```

GitHub also runs CodeQL, dependency review, `pip-audit` and `npm audit`. The release workflow performs Trivy filesystem and container scans and refuses HIGH or CRITICAL fixable findings. Do not suppress findings or disable a check to make CI pass; fix the cause or document a reviewed, time-bound exception in a separate security decision.

Validate deployment-related changes with `docker compose config --quiet`, both Docker image builds and a health check against a clean local stack. Never use real credentials in build arguments, images, test fixtures or workflow logs.

## Git and GitHub workflow

1. Start from the latest `master`: `git fetch upstream && git switch master && git pull --ff-only upstream master`.
2. Create a focused branch: `feat/<topic>`, `fix/<topic>`, `docs/<topic>`, `refactor/<topic>`, `test/<topic>` or `chore/<topic>`.
3. Make small commits with tests and documentation. Do not mix unrelated refactors with a fix.
4. Rebase or merge the latest `upstream/master`, resolve conflicts locally, rerun affected checks and push normally. Never force-push a protected shared branch; use `--force-with-lease` on your own review branch only when collaborators have agreed.
5. Open a pull request against `master` and complete the checklist below.

Use [Conventional Commits](https://www.conventionalcommits.org/) with an optional scope:

```text
feat(alerts): add reviewer assignment
fix(worker): make retry state idempotent
docs(contributing): clarify accessibility checks
refactor(api): extract export authorization
test(rules): cover threshold boundaries
chore(deps): update frontend tooling
```

Use `!` and a `BREAKING CHANGE:` footer for an incompatible change. Explain the migration path and update the changelog and relevant API or deployment documentation.

### Pull requests and review

A pull request must explain the problem, the chosen approach and trade-offs, testing evidence, coverage impact, screenshots or recordings for visible UI changes, accessibility evidence and any security/deployment implications. Link the issue with `Closes #<number>` when appropriate.

At least one maintainer should review non-trivial changes. Authors must address every review thread or explain why no change is needed. Reviewers check correctness, scope, maintainability, test quality, accessibility, threat boundaries, dependency changes and documentation. The author must resolve merge conflicts and rerun all affected checks after the resolution.

`master` should require pull requests, at least one approval, resolved conversations, linear history, no force pushes or deletion, and these passing checks before merge:

- `CI passed` (the aggregate for backend, frontend, UI package, Playwright, accessibility, Docker and Compose jobs).
- `CodeQL (python)` and `CodeQL (javascript-typescript)`.
- `Dependency review` and `Dependency audit`.
- The deployment preview/check when the integration is enabled.

**Current repository setting:** a repository ruleset named `Detection Monitor — Master Protection` is active, but its branch include list is empty and GitHub reports no effective rules for `master`. It also does not configure required status checks. Until a maintainer corrects that ruleset, reviewers must treat the requirements above as merge policy and verify them manually. Do not describe `master` as effectively protected or bypass failed checks.

Use squash merge for a noisy development history or rebase merge for already curated Conventional Commits. Do not merge your own pull request while required review or checks are outstanding.

## CI/CD and releases

| Workflow | Trigger | Validation |
| --- | --- | --- |
| `.github/workflows/ci.yml` | Pull requests and pushes to `master` | Ruff; backend tests and coverage; ESLint; TypeScript; frontend/UI tests and coverage; production build; five Playwright projects; axe-core; Docker builds; Compose validation |
| `.github/workflows/security.yml` | Pull requests, pushes to `master`, and weekly schedule | CodeQL for Python and JavaScript/TypeScript, dependency review, `pip-audit` and npm audits |
| `.github/workflows/publish-packages.yml` | Semantic-version tag or manual dispatch | Tests, build validation, Trivy scans, then GHCR publication with SBOM and provenance |

CI coverage reports are attached as workflow artifacts, and pull requests receive a coverage summary comment. Investigate failures from the job log and reproduce them locally. A retry is appropriate only for identified infrastructure instability; it is not a fix for a deterministic failure.

Releases follow [Semantic Versioning](https://semver.org/) and [Keep a Changelog](https://keepachangelog.com/). Add user-visible changes under `Unreleased` in [CHANGELOG.md](CHANGELOG.md). A maintainer updates the release version and changelog, verifies CI and security results, and pushes an annotated `vMAJOR.MINOR.PATCH` tag. Stable tags publish API and web images to GHCR; prerelease tags do not update `latest`. Never retag an existing release.

## Documentation standards

Documentation is part of the change, not a follow-up:

- Update [README.md](README.md) for supported setup, features, architecture summaries and public usage.
- Update this guide when contributor commands, gates or workflow policy change.
- Update [SECURITY.md](SECURITY.md) for supported versions, disclosure or security controls.
- Update [CHANGELOG.md](CHANGELOG.md) for user-visible changes and breaking changes.
- Update `docs/architecture.md`, `docs/testing.md`, `docs/accessibility.md` and relevant design, risk, policy or troubleshooting documents when their claims change.
- Treat the generated FastAPI OpenAPI document at `/docs` as the API reference: keep route schemas, descriptions, response codes and examples accurate.
- Document new deployment variables and operational steps in the README and `.env.example` files.

Use relative links for repository files, sentence-case headings, fenced code blocks with a language, and commands copied from the real scripts or workflow. Verify every changed internal link and avoid time-sensitive test counts or coverage claims unless they are tied to a named commit and measured report.

The repository does not currently contain a `CODE_OF_CONDUCT.md`. Do not link to or claim one exists. If maintainers adopt one, add it in a dedicated governance pull request and link it from the README and this guide.

## Pull request checklist

Copy this checklist into the pull request and mark each applicable item. Explain any item that is not applicable.

- [ ] Code follows the project coding and naming standards.
- [ ] No unused or duplicated code, unnecessary dependencies or generated files are included.
- [ ] The production build completes successfully.
- [ ] Ruff and ESLint pass as applicable.
- [ ] Type checking passes.
- [ ] All required unit, component, API, integration and regression tests pass.
- [ ] Coverage meets the configured 90% thresholds without artificial exclusions or weak assertions.
- [ ] Playwright end-to-end, cross-browser and responsive tests pass where applicable.
- [ ] Automated accessibility checks pass and relevant manual checks are recorded.
- [ ] Security scans and dependency audits pass where applicable.
- [ ] Docker/Compose and deployment validation pass where applicable.
- [ ] Documentation and `CHANGELOG.md` are updated where applicable.
- [ ] No credentials, secrets, personal data or sensitive information are committed.
- [ ] Required CI/CD checks pass and review conversations are resolved.
- [ ] Breaking changes include migration guidance, a `BREAKING CHANGE:` footer and release documentation.

By contributing, you agree that your contribution is licensed under the repository's [MIT License](LICENSE), subject to the third-party and asset notes in [docs/licence-notes.md](docs/licence-notes.md) and [docs/copyright.md](docs/copyright.md).
