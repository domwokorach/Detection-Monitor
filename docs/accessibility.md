# Accessibility

**Target:** WCAG 2.2 level AA. **Status:** automated checks pass; manual review is partly done. Full conformance is **not claimed**: automated tools find only a subset of issues, and no independent audit or assistive-technology user testing has been carried out. The in-app statement is at `#/accessibility`.

## Automated checks (all passing)

`frontend/e2e/accessibility.e2e.ts` runs axe-core with the `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa` and `wcag22aa` rule sets, and fails the build on any **critical or serious** violation. It covers:

- the sign-in page and all 15 application pages in the dark theme (including the policy pages);
- the dashboard, alerts, transactions, settings and privacy pages in the light theme;
- the alert review sheet and the rule dialog (modals);
- on desktop Chrome and on Pixel 7 emulation.

Moderate and minor findings (none at the time of writing) are attached to the Playwright report rather than failing the build.

Further automated assertions in the same suite and in `responsive.e2e.ts`:

| Check | WCAG |
|---|---|
| Dialogs trap focus, close on Escape and **return focus to the control that opened them** | 2.4.3 Focus Order, 2.1.2 |
| Every visible interactive control has an accessible name; the focused control shows a focus indicator | 4.1.2, 2.4.7 |
| No infinite CSS animation under `prefers-reduced-motion: reduce` | 2.3.3 |
| No horizontal scroll at 640px (200% zoom of 1280px) and on mobile | 1.4.10 Reflow |
| Interactive controls are at least 24x24 CSS px (documented exceptions below) | 2.5.8 Target Size (Minimum) |
| The skip link moves focus to `<main>`; exactly one `<main>` per page | 2.4.1, 1.3.1 |
| ESLint `jsx-a11y` rules on all source | various |

## Defects found by these checks and fixed

| Defect | Fix |
|---|---|
| Two nested `<main>` landmarks (the sidebar inset rendered `<main>` and the app rendered another) | The inset is a `<div>`. |
| Dialogs, alert dialogs and sheets lost focus to `<body>` on close | `useReturnFocus` in the shared dialog, alert-dialog and sheet components. |
| Low contrast: muted text 3.7:1 in dark mode, status colours and tab labels in light mode | Theme tokens raised to at least 4.5:1 (`--subtle`, `--sev-crit`, `--destructive`, `--ok`, `--hl`, risk colours now theme-aware CSS variables). |
| `aria-label` on non-interactive `<p>` and `<div>` elements (KPI figures) | Visible text plus visually hidden text; KPI groups get `role="group"`. |
| Accessible names that did not contain the visible text (KPI cards, logo link, account menu, date range, location list, Investigate buttons) | Names derive from the visible text (WCAG 2.5.3 Label in Name). |
| Progress bars and slider thumbs without names | Decorative bars hidden; slider thumbs named. |
| Tabs whose `aria-controls` pointed at no element (alerts) | The active tab's panel now wraps the table. |
| Empty `role="tooltip"` element always in the DOM (inequality chart) | Hidden from assistive technology until shown. |
| Alerts page scrolled horizontally by 80px at 1280px (flex child without `min-w-0`) | `min-w-0` on the content area. |
| Column-header sort buttons remounted on every sort, dropping keyboard focus (alerts, transactions) | Headers are no longer components declared inside render. |

## Documented exceptions for target size (SC 2.5.8)

- Inline text links, and the inline "Exit demo" button inside the demo banner sentence (the *inline* exception).
- The sidebar rail (16px drag handle). A 32px "Toggle sidebar" button provides the same function (the *equivalent control* exception).

## Manual checks

| Check | Status |
|---|---|
| Keyboard-only walk of every page, dialogs and menus | Partly done: automated focus-trap, skip-link and focus-indicator tests; **a full manual pass is outstanding** |
| Screen reader review (NVDA/JAWS on Windows, VoiceOver on macOS and iOS, TalkBack) | **Not performed.** |
| 400% zoom and text-spacing overrides (1.4.4, 1.4.12) | **Not performed** (200% reflow is automated). |
| Windows High Contrast / forced colours | **Not performed.** |
| Voice control and switch access | **Not performed.** |
| Cognitive review: error messages, timeouts, consistent help (3.x criteria) | Not performed beyond the form-error assertions in the tests. |

## Known limitations

- **UK Risk Map:** a pointer-driven visual. The ranked "High-risk counties" list and the county details panel carry the same information as text; place labels drawn by the third-party tile service are not exposed to screen readers.
- **Charts:** Recharts and D3 charts have limited text alternatives; the same figures are available in tables and CSV exports.
- **Live regions:** values refresh automatically and not every change is announced.
- **Light theme coverage:** axe runs on five pages in the light theme (not all fifteen).

An independent audit with assistive-technology users is recommended before production use.
