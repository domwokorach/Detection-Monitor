import { screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { expect, it, vi } from 'vitest'
import { renderWithProviders, signInDemo } from '@/test/helpers'
import { server } from '@/test/server'
import RiskMapPage from './risk-map'

vi.mock('react-map-gl/maplibre', async () => (await import('@/test/mockMapGL')).mapGLModule)

// The boundary download is cached per module instance, so the failure case needs a file of its own.
it('shows the boundary error when the dataset cannot be loaded', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  server.use(http.get('/data/topo.json', () => new HttpResponse(null, { status: 404 })))
  await signInDemo('map'); renderWithProviders(<RiskMapPage />)
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Boundary file returned 404'))
})
