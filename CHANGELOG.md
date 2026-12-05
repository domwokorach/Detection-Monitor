# Changelog

All notable changes are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added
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
