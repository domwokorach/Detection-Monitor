# Changelog

All notable changes are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

## [1.0.0] - 2026-12-05

First stable release. React is the single supported frontend.

### Breaking
- **The Vue 3 port (`frontend-vue/`) has been removed**, together with its Vercel service and the `/vue` route, its CI job, Dependabot entry, audit and image-scan paths, and documentation. Every Vue page had a React counterpart; the Vue Customers, Reports and Settings pages were placeholders, and the React app has real Reports and Settings pages, so no functionality was lost. Anything that linked to `/vue` must use the React app at `/`. Git history is preserved.

### Added
- **Frontend test suite: __FE_TESTS__ tests in __FE_FILES__ files** (Vitest, React Testing Library, Testing Library User Event, jest-dom, jsdom, MSW). Coverage of `frontend/src` rose from about 6% to **__FE_S__% statements, __FE_B__% branches, __FE_F__% functions, __FE_L__% lines**, with 90% on every metric now enforced in `vite.config.ts` and in CI. Only vendored shadcn primitives, type declarations and tests are excluded ([docs/testing.md](docs/testing.md)).
- **Playwright across five projects**: Chromium, Firefox, WebKit, Pixel 7 (mobile Chrome) and iPhone 14 (mobile Safari), with navigation, investigation, authentication (stubbed API), responsive and accessibility journeys; failure screenshots, videos and traces; CI installs browsers with OS dependencies.
- **Accessibility testing** with `@axe-core/playwright` (WCAG 2.0/2.1/2.2 A and AA rule sets) on the sign-in page, all 15 pages, both themes and the modals; CI fails on any critical or serious violation. `eslint-plugin-jsx-a11y` runs in the lint step. [docs/accessibility.md](docs/accessibility.md) records what was found, what was fixed and which manual checks remain.
- ESLint (`typescript-eslint`, `react-hooks`, `jsx-a11y`), `npm run lint`, `npm run typecheck`.
- CI reporting: frontend and backend coverage tables in job summaries and in a sticky pull request comment, downloadable HTML/LCOV/JSON coverage artefacts, coverage badges generated from measured values, a Docker image build check, and a `CI passed` aggregate check.
- `docs/testing.md`, `docs/accessibility.md`, `docs/troubleshooting.md`.
- 90 backend tests (76 -> 166) covering rule administration and validation, alert workflow guards, role-based masking, the audit chain's tamper detection, TrueLayer import (mocked HTTP), the outbox worker and retry/failure path, SSE streams, export jobs and retention. Backend coverage rose from 80% (combined) to 97.7% lines and 92% branches, enforced at 90% in CI.
- `CONTRIBUTING.md`, `CHANGELOG.md`, `.editorconfig`, Dependabot configuration (monthly, grouped minor/patch updates, 3 open PRs per ecosystem, no automatic major bumps) and `docs/architecture.md`.

### Fixed
- **Accessibility:** nested `<main>` landmarks; focus lost to `<body>` when dialogs, alert dialogs and sheets closed; colour contrast below 4.5:1 in both themes; invalid `aria-label` on non-interactive elements; accessible names that omitted their visible text; unnamed progress bars and slider thumbs; tabs referencing a missing panel; an always-present empty tooltip; sort-header buttons that lost keyboard focus on every sort (alerts and transactions).
- Horizontal page scroll of 80px on the Alerts page at 1280px width.
- "Mark evidence reviewed" did not reload the investigation timeline, because a void-returning action was treated as a failure.
- Publishing workflow failed with `Unable to resolve action aquasecurity/trivy-action@0.28.0`: upgraded to v0.36.0 pinned to a commit SHA (resolves critical advisory GHSA-69fq-xp46-6x23).
- CodeQL `js/identity-replacement` in `data-experiments/uk-population-map`.

### Changed
- Reference documents (`design`, `policy`, `risk`, `rules`, `copyright`, `licence-notes`) moved from the repository root to `docs/`; `LICENSE` and `SECURITY.md` stay at the root. All links updated.
- `uk-population-map/` and `uk-cities-inequality/` moved under `data-experiments/`.
- `.env.example`: removed the pre-filled TrueLayer client ID.
- Frontend Docker image installs with `npm ci`. README screenshots are real captures of the React app (they previously showed the Vue variant).
- `SECURITY.md`: supported versions and the description of automated scanning updated.

### Removed
- `frontend-vue/` (see Breaking), the unused `src/lib/highlighter.tsx` and its `shiki` dependency, the empty root `package-lock.json`, the unused `frontend/src/hooks/use-highlighted-code.ts`, and unused imports and variables flagged by Ruff in the backend.

### Security
- Frontend: `npm audit` fixes for the `shadcn` toolchain (`cross-spawn` critical, `minimatch`, `ts-morph`) and an upgrade to Vitest 5.1 (`tinypool` critical, `@vitest/mocker`). All packages report 0 known vulnerabilities; `pip-audit` reports none for the backend.
- `security.yml`: CodeQL (Python, JavaScript/TypeScript), dependency review on pull requests, pip-audit and npm audit.

### Known gaps
- No manual screen-reader, 400% zoom, forced-colours or voice-control review has been done; see [docs/accessibility.md](docs/accessibility.md). Full WCAG 2.2 AA conformance is not claimed.
- The Playwright suites run against demo data and a stubbed API; there is no browser test against a live PostgreSQL-backed stack.
- MapLibre rendering is verified only by one Playwright shell test; unit tests replace MapLibre with a stand-in because jsdom has no WebGL.
