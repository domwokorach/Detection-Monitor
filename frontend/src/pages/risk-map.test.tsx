import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { api, set } from '@/store/app'
import { mapControl } from '@/test/mockMapGL'
import { renderWithProviders, signInDemo } from '@/test/helpers'
import RiskMapPage from './risk-map'

vi.mock('react-map-gl/maplibre', async () => (await import('@/test/mockMapGL')).mapGLModule)
beforeEach(() => { mapControl.reset(); vi.spyOn(console, 'error').mockImplementation(() => {}) })

describe('UK Risk Map page', () => {
  it('ranks high-risk counties from the live feed and focuses one on click', async () => {
    const user = userEvent.setup()
    await signInDemo('map'); renderWithProviders(<RiskMapPage />)
    expect(screen.getByRole('heading', { level: 1, name: 'UK Risk Map' })).toBeInTheDocument(); expect(screen.getByText('Risk Threshold: 60+')).toBeInTheDocument(); expect(screen.getByText('Demo data')).toBeInTheDocument()
    expect(await screen.findByRole('region', { name: 'UK fraud risk map' })).toBeInTheDocument()
    const list = await screen.findAllByRole('button', { name: /alerts? ·/ })
    expect(list.length).toBeGreaterThan(0)
    act(() => mapControl.props.onLoad()); mapControl.map.fitBounds.mockClear()
    await user.click(list[0]); expect(await screen.findByRole('complementary')).toBeInTheDocument(); expect(mapControl.map.fitBounds).toHaveBeenCalled()
  })
  it('says when no county is at risk, and hides the demo badge for live data', async () => {
    await signInDemo('map'); set({ demo: false })
    vi.spyOn(api(), 'riskMap').mockResolvedValue({ threshold: 60, generated_at: '', version: 'x', unlocated: 0, events: [] })
    renderWithProviders(<RiskMapPage />)
    expect(await screen.findByText('No counties at 60+ right now.')).toBeInTheDocument(); expect(screen.queryByText('Demo data')).not.toBeInTheDocument()
    expect(screen.getByText('0 at 60+ · select to focus')).toBeInTheDocument()
  })
})
