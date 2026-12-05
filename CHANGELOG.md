# Changelog

All notable changes are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Security
- Frontend: `npm audit` fixes for the `shadcn` toolchain (`cross-spawn` critical, `minimatch`, `ts-morph`) and an upgrade to Vitest 5.1 (`tinypool` critical, `@vitest/mocker`). All three packages now report 0 known vulnerabilities; `pip-audit` reports none for the backend.
- New `security.yml` workflow: CodeQL (Python, JavaScript/TypeScript), dependency review on pull requests, and pip-audit / npm audit.

### Added
- 90 backend tests (76 -> 166) covering rule administration and validation, alert workflow guards, role-based masking, the audit chain's tamper detection, TrueLayer import (mocked HTTP), the outbox worker and retry/failure path, SSE streams, export jobs and retention. Backend coverage rose from 80% (combined) to 97.7% lines and 92.0% branches.
- Coverage enforcement in CI: backend line and branch coverage each must reach 90% (`backend/scripts/check_coverage.py`); `packages/ui` thresholds at 90%; frontend ratchet at the measured baseline. Coverage reports upload as artefacts and the Playwright report always uploads.
- `CONTRIBUTING.md`, `CHANGELOG.md`, `.editorconfig`, Dependabot configuration (monthly, grouped minor/patch updates, 3 open PRs per ecosystem, no automatic major bumps) and `docs/architecture.md`.
- Ruff lint step (errors and pyflakes) for the backend, in CI and `backend/pyproject.toml`.

### Changed
- Reference documents (`design`, `policy`, `risk`, `rules`, `copyright`, `licence-notes`) moved from the repository root to `docs/`; `LICENSE` and `SECURITY.md` stay at the root. All links updated.
- `uk-population-map/` and `uk-cities-inequality/` moved under `data-experiments/`.
- `.env.example`: removed the pre-filled TrueLayer client ID.

### Removed
- Empty root `package-lock.json`.
- Unused `frontend-vue/src/lib/ukSample.ts` and `frontend/src/hooks/use-highlighted-code.ts`.
- Stale nested `frontend-vue/.git` directory.
- Unused imports and variables flagged by Ruff in the backend.

### Known gaps
- Front-end unit coverage is about 6% of `frontend/src`; component-level tests are still to be written to reach the 90% target. `frontend-vue` has no automated tests beyond its build and type-check.
