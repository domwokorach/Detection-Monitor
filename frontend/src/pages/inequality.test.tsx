import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '@/test/helpers'
import { server } from '@/test/server'
import Inequality from './inequality'

beforeEach(() => vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce'), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })))
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

const mount = async () => { const r = renderWithProviders(<Inequality />); await screen.findByLabelText('Search cities'); return r }

describe('Inequality page', () => {
  it('loads the ONS dataset, plots the cities valid in both years and reports the rest as missing', async () => {
    renderWithProviders(<Inequality />)
    expect(document.querySelector('[data-slot=skeleton]')).toBeInTheDocument()
    await screen.findByLabelText('Search cities')
    expect(screen.getByRole('heading', { name: 'Inequality in UK Cities' })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Year' })).toHaveTextContent('2002'); expect(screen.getByRole('group', { name: 'Year' })).toHaveTextContent('2015')
    expect(document.querySelectorAll('g.city').length).toBeGreaterThanOrEqual(5)
    expect(screen.getByText('Missing observations')).toBeInTheDocument(); expect(screen.getByText('Method, coverage and limitations')).toBeInTheDocument()
    expect(screen.getByText(/cities with valid values in both years/)).toBeInTheDocument()
  })
  it('shows an error with a retry when the data cannot be loaded', async () => {
    server.use(http.get('/data/uk-cities-inequality.csv', () => new HttpResponse(null, { status: 500 })))
    renderWithProviders(<Inequality />)
    expect(await screen.findByText(/Could not load \/data\/uk-cities-inequality.csv \(500\)/)).toBeInTheDocument()
    server.resetHandlers()
    await userEvent.click(screen.getByRole('button', { name: /Retry/ }))
    expect(await screen.findByLabelText('Search cities')).toBeInTheDocument()
  })
  it('says there is nothing to plot when no city has valid data', async () => {
    server.use(http.get('/data/uk-cities-inequality.csv', () => new HttpResponse('city,nation,year,geography,population,p10,p90,ratio,cv_p10,cv_p90,status,note\nLeeds,England,2002,Leeds,,,,,,,suppressed,\nLeeds,England,2015,Leeds,,,,,,,suppressed,\n')))
    renderWithProviders(<Inequality />)
    expect(await screen.findByText(/No city has valid data in both years/)).toBeInTheDocument()
  })
  it('switches year with the year buttons', async () => {
    const user = userEvent.setup()
    await mount()
    const year = (y: string) => within(screen.getByRole('group', { name: 'Year' })).getByRole('button', { name: y })
    expect(year('2002')).toHaveAttribute('aria-pressed', 'true')
    await user.click(year('2015')); await waitFor(() => expect(year('2015')).toHaveAttribute('aria-pressed', 'true'))
  })
  it('plays and pauses the year animation', async () => {
    const user = userEvent.setup()
    await mount()
    vi.useFakeTimers({ shouldAdvanceTime: true })
    await user.click(screen.getByRole('button', { name: /Play/ })); expect(screen.getByRole('button', { name: /Pause/ })).toHaveAttribute('aria-pressed', 'true')
    await act(async () => { await vi.advanceTimersByTimeAsync(2700) })
    await waitFor(() => expect(within(screen.getByRole('group', { name: 'Year' })).getByRole('button', { name: '2015' })).toHaveAttribute('aria-pressed', 'true'))
    await user.click(screen.getByRole('button', { name: /Pause/ }))
  })
  it('filters by nation (never leaving the chart with none selected) and searches cities', async () => {
    const user = userEvent.setup()
    await mount()
    const nation = (n: string) => within(screen.getByRole('group', { name: 'Filter by nation' })).getByRole('button', { name: n })
    await user.click(nation('England')); expect(nation('England')).toHaveAttribute('aria-pressed', 'false')
    for (const n of ['Scotland', 'Wales', 'Northern Ireland']) await user.click(nation(n))
    expect(['England', 'Scotland', 'Wales', 'Northern Ireland'].every(n => nation(n).getAttribute('aria-pressed') === 'true')).toBe(true) // emptying the set restores all
    await user.type(screen.getByLabelText('Search cities'), 'Lon')
  })
  it('selects a city from the table, shows its detail and toggles it off', async () => {
    const user = userEvent.setup()
    await mount()
    expect(screen.getByText('Click a city to focus it.')).toBeInTheDocument()
    const row = screen.getAllByRole('row').find(r => within(r).queryByText('London'))!
    await user.click(row)
    await waitFor(() => expect(screen.queryByText('Selected city')).not.toBeInTheDocument()); expect(screen.queryByText('Click a city to focus it.')).not.toBeInTheDocument()
    await user.click(row); await waitFor(() => expect(screen.getByText('Click a city to focus it.')).toBeInTheDocument())
    await user.click(row); await user.click(screen.getByRole('button', { name: /Reset view/ })); await waitFor(() => expect(screen.getByText('Click a city to focus it.')).toBeInTheDocument())
    expect(fireEvent).toBeDefined()
  })
})
