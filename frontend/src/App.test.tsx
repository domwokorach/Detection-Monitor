import { describe, expect, it } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import App from '@/App'
import { renderWithProviders, signInDemo } from '@/test/helpers'

describe('App', () => {
  it('shows the sign-in screen when signed out', () => {
    renderWithProviders(<App />)
    expect(screen.getByRole('button', { name: /demo/i })).toBeInTheDocument()
  })
  it('renders the shell and the command centre after entering demo mode', async () => {
    renderWithProviders(<App />)
    await signInDemo('command')
    await waitFor(() => expect(screen.getByRole('main')).toBeInTheDocument())
    expect(await screen.findByText(/Demo data/)).toBeInTheDocument()
    expect(document.title).toContain('Operational Overview')
  })
})
