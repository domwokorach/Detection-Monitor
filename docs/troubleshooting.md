# Troubleshooting

## Local setup

| Symptom | Cause and fix |
|---|---|
| `npm ci` fails with `ERESOLVE` mentioning `msw` and `typescript` | `msw@3` needs TypeScript 5.9+. The frontend pins `msw@^2` with TypeScript 5.7; do not bump `msw` to 3 until TypeScript is upgraded. |
| `eslint-plugin-jsx-a11y` peer dependency error | It supports ESLint up to 9. The project uses `eslint@^9`; do not upgrade to ESLint 10 until the plugin does. |
| The UI shows "Cannot reach the API" | The FastAPI backend is not running. Start it (`docker compose up`) or choose **Explore with demo data**. |
| A white map area on the UK Risk Map | The OpenFreeMap tile service is unreachable (offline or blocked). Boundaries and markers still render; a banner explains the tile failure. |
| Login works in demo mode but not live | Check `.env` (`JWT_SECRET`, seeded users) and that `/api/health` responds. |

## Tests

| Symptom | Cause and fix |
|---|---|
| `Not implemented: HTMLCanvasElement's getContext()` printed during Vitest | Harmless jsdom notice from a charting dependency; it does not fail tests. |
| A Vitest suite reports `unhandled request` | MSW is strict: add a handler with `server.use(...)` (see `src/test/server.ts`). |
| Playwright: `Executable doesn't exist` | Run `npx playwright install --with-deps` once. |
| Playwright WebKit or Firefox fails to launch on Linux | Install the OS dependencies with `--with-deps` (needs `sudo` on a workstation). |
| Axe fails after a UI change with `color-contrast` | Use theme tokens (`text-muted-foreground`, `text-subtle`, `--risk-*`), not raw hex colours; tokens are tuned to 4.5:1 in both themes. |
| Axe fails with `label-content-name-mismatch` | Do not give a control an `aria-label` that omits its visible text; let the name come from the content or include the visible words. |
| Coverage fell below 90% | Add tests for the new code. Do not exclude files or lower thresholds in `vite.config.ts`. |

## CI

| Symptom | Cause and fix |
|---|---|
| `Unable to resolve action aquasecurity/trivy-action@0.28.0` | The old tag was withdrawn after a supply-chain compromise. Use the pinned commit in `publish-packages.yml`. |
| `Update coverage badges` fails to push | The `badges` branch must exist and must not be protected. |
| Required check shows "Expected, waiting" | The check name changed. Required names are listed in [testing.md](testing.md#cicd-and-branch-protection). |
