# @domwokorach/detection-monitor-ui

Small, accessible React components extracted from [Detection Monitor](../../README.md).

- `RiskBadge`, `StatusBadge`: severity and status shown as text plus colour, never colour alone
- `KpiCard`, `EmptyState`, `LoadingState`
- `ThemeToggle`
- `risk` helpers: score-to-band mapping shared with the dashboard

```bash
npm ci
npm run typecheck && npm test && npm run build
```

Tested with Vitest and React Testing Library. Published to GitHub Packages (private); not affiliated with any bank or regulator.
