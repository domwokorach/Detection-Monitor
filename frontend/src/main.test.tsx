import { screen } from '@testing-library/react'
import { expect, it } from 'vitest'

// main.tsx is the bootstrap: it mounts the app into #root with the theme and query providers, then restores a session.
it('mounts the application into #root and shows the sign-in screen when there is no stored session', async () => {
  document.body.innerHTML = '<div id="root"></div>'
  await import('./main')
  expect(await screen.findByRole('button', { name: /Explore with demo data/ })).toBeInTheDocument()
  expect(document.documentElement).toHaveClass('dark')
})
