import { describe, expect, it } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import App from '@/App'
import { renderWithProviders, signInDemo } from '@/test/helpers'
import type { Page } from '@/types'

const TITLES: Record<Page, string> = { command: 'Operational Overview', transactions: 'Transaction Monitoring', map: 'UK Risk Map', alerts: 'Suspicious Alerts', rules: 'Risk Rules Engine', investigations: 'Investigations', cases: 'Cases', watchlist: 'Watchlist', reports: 'Reports', inequality: 'UK City Inequality', audit: 'Audit History', settings: 'Settings', terms: 'Terms & Conditions', privacy: 'Privacy Policy', security: 'Risk & Security', accessibility: 'Accessibility' }

describe('every routed page renders in demo mode', () => {
  for (const [page, title] of Object.entries(TITLES) as [Page, string][]) {
    it(`${page}`, async () => {
      renderWithProviders(<App />)
      await signInDemo(page)
      await waitFor(() => expect(document.title).toContain(title))
      expect(await screen.findByRole('main')).toBeInTheDocument()
    }, 20_000)
  }
})
