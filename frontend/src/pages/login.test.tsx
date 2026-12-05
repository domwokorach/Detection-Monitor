import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { server } from '@/test/server'
import { getState } from '@/store/app'
import { renderWithProviders } from '@/test/helpers'
import Login from './login'

const emptyApi = () => [
  http.get('/api/overview', () => HttpResponse.json({})), http.get('/api/analytics/daily', () => HttpResponse.json([])),
  ...['alerts', 'transactions', 'rules', 'rules/stats', 'accounts', 'audit', 'merchants'].map(p => http.get(`/api/${p}`, () => HttpResponse.json([]))),
]

describe('Login page', () => {
  it('renders an accessible sign-in form with the demo option', () => {
    renderWithProviders(<Login />)
    expect(screen.getByRole('main')).toBeInTheDocument()
    expect(screen.getByLabelText('Email')).toHaveValue('admin@demo.local'); expect(screen.getByLabelText('Password')).toBeRequired()
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled(); expect(screen.getByText(/No backend needed/)).toBeInTheDocument()
  })
  it('signs in with the API', async () => {
    const user = userEvent.setup()
    server.use(...emptyApi(), http.post('/api/auth/login', async ({ request }) => {
      const b = await request.json() as { email: string; password: string }
      return b.password === 'right' ? HttpResponse.json({ access_token: 't', token_type: 'bearer', user: { id: '1', email: b.email, display_name: 'Live', role: 'admin' } }) : HttpResponse.json({ detail: 'Incorrect email or password' }, { status: 401 })
    }))
    renderWithProviders(<Login />)
    await user.type(screen.getByLabelText('Password'), 'wrong'); await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByText('Incorrect email or password')).toBeInTheDocument()
    expect(screen.getByLabelText('Password')).toHaveAttribute('aria-invalid', 'true'); expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled()
    expect(screen.queryByText(/backend looks offline/)).not.toBeInTheDocument()
    await user.clear(screen.getByLabelText('Password')); await user.type(screen.getByLabelText('Password'), 'right'); await user.click(screen.getByRole('button', { name: 'Sign in' }))
    await waitFor(() => expect(getState().user?.display_name).toBe('Live'))
  })
  it('suggests demo mode when the backend is unreachable', async () => {
    const user = userEvent.setup()
    server.use(http.post('/api/auth/login', () => HttpResponse.error()))
    renderWithProviders(<Login />)
    await user.type(screen.getByLabelText('Password'), 'x'); await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByText(/Cannot reach the API/)).toBeInTheDocument(); expect(screen.getByText(/The backend looks offline/)).toBeInTheDocument()
  })
  it('enters demo mode without a backend', async () => {
    renderWithProviders(<Login />)
    await userEvent.click(screen.getByRole('button', { name: /Explore with demo data/ }))
    await waitFor(() => expect(getState()).toMatchObject({ demo: true }))
  })
})
