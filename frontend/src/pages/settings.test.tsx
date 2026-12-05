import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, getState, set } from '@/store/app'
import { renderWithProviders, signInDemo } from '@/test/helpers'
import Settings from './settings'

beforeEach(() => { vi.spyOn(toast, 'success').mockReturnValue(1); vi.spyOn(toast, 'error').mockReturnValue(1) })
afterEach(() => { vi.unstubAllGlobals(); set({ settingsTab: 'profile' }) })
const mount = async (email = 'admin@demo.local', tab = 'profile') => { await signInDemo('settings', email); set({ settingsTab: tab }); return renderWithProviders(<Settings />) }

describe('Settings page', () => {
  it('shows the profile read-only, with role-specific guidance', async () => {
    const { unmount } = await mount()
    expect(screen.getByLabelText('Name')).toHaveValue('Morgan Admin'); expect(screen.getByLabelText('Name')).toHaveAttribute('readonly'); expect(screen.getByLabelText('Email')).toHaveValue('admin@demo.local')
    expect(screen.getByText('admin')).toBeInTheDocument(); expect(screen.getByText(/Administrators can edit rules/)).toBeInTheDocument(); unmount()
    await mount('analyst@demo.local'); expect(screen.getByText(/Rule changes need an administrator/)).toBeInTheDocument()
  })
  it('switches tabs', async () => {
    const user = userEvent.setup(); await mount()
    for (const t of ['Appearance', 'Notifications', 'Security', 'Integrations', 'Profile']) { await user.click(screen.getByRole('tab', { name: t })); expect(screen.getByRole('tab', { name: t })).toHaveAttribute('aria-selected', 'true') }
  })
  it('changes and remembers the theme', async () => {
    const user = userEvent.setup(); await mount('admin@demo.local', 'appearance')
    expect(screen.getByRole('radio', { name: 'Dark' })).toBeChecked()
    await user.click(screen.getByText('Light')); await waitFor(() => expect(screen.getByRole('radio', { name: 'Light' })).toBeChecked()); expect(localStorage.getItem('detection-monitor.theme')).toBe('light')
    await user.click(screen.getByText('System')); await waitFor(() => expect(screen.getByRole('radio', { name: 'System' })).toBeChecked())
  })
  it('saves notification preferences in this browser', async () => {
    const user = userEvent.setup(); await mount('admin@demo.local', 'notifications')
    const sw = screen.getByRole('switch', { name: 'High-risk transactions' }); expect(sw).toBeChecked()
    await user.click(sw); expect(sw).not.toBeChecked(); expect(toast.success).toHaveBeenCalledWith('Preference saved'); expect(JSON.parse(localStorage.getItem('detection-monitor.notifications')!)).toEqual({ highRisk: false, assigned: true })
    await user.click(screen.getByRole('switch', { name: 'Assignment changes' })); expect(JSON.parse(localStorage.getItem('detection-monitor.notifications')!)).toEqual({ highRisk: false, assigned: false })
  })
  it('restores saved preferences, ignoring corrupt storage', async () => {
    localStorage.setItem('detection-monitor.notifications', JSON.stringify({ highRisk: false })); const first = await mount('admin@demo.local', 'notifications')
    expect(screen.getByRole('switch', { name: 'High-risk transactions' })).not.toBeChecked(); expect(screen.getByRole('switch', { name: 'Assignment changes' })).toBeChecked(); first.unmount()
    localStorage.setItem('detection-monitor.notifications', '{bad'); renderWithProviders(<Settings />); expect(screen.getByRole('switch', { name: 'High-risk transactions' })).toBeChecked()
  })
  it('survives blocked storage when saving preferences', async () => {
    const user = userEvent.setup(); await mount('admin@demo.local', 'notifications')
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    await user.click(screen.getByRole('switch', { name: 'High-risk transactions' })); expect(toast.success).toHaveBeenCalledWith('Preference saved')
  })
  it('signs out from the security tab', async () => {
    const user = userEvent.setup(); await mount('admin@demo.local', 'security')
    expect(screen.getByText(/Signed in as/)).toHaveTextContent('admin@demo.local'); await user.click(screen.getByRole('button', { name: 'Sign out of this session' }))
    await waitFor(() => expect(getState().user).toBeNull())
  })

  describe('integrations', () => {
    it('reports demo mode and that bank connection is unavailable', async () => {
      await mount('admin@demo.local', 'integrations')
      expect(screen.getByText('Demo data (no backend)')).toBeInTheDocument(); expect(screen.getByText('Not available in demo mode')).toBeInTheDocument(); expect(screen.getByText(/Last sync/)).toBeInTheDocument()
    })
    it('asks non-admins to involve an administrator', async () => {
      await mount('analyst@demo.local', 'integrations'); set({ demo: false })
      expect(await screen.findByText('Administrator access required')).toBeInTheDocument(); expect(screen.getByText('Connected')).toBeInTheDocument()
    })
    it('reports an unreachable backend', async () => {
      await mount('admin@demo.local', 'integrations'); set({ demo: false, live: false, lastUpdated: null })
      expect(await screen.findByText('Unreachable')).toBeInTheDocument(); expect(screen.queryByText(/Last sync/)).not.toBeInTheDocument()
    })
    it('starts the sandbox bank connection by redirecting to the provider', async () => {
      const user = userEvent.setup(); await mount('admin@demo.local', 'integrations'); set({ demo: false })
      const assign = vi.fn(); vi.stubGlobal('location', { ...window.location, assign })
      vi.spyOn(api(), 'bankConnectUrl').mockResolvedValue({ auth_url: 'https://auth.truelayer-sandbox.com/?x=1' })
      await user.click(await screen.findByRole('button', { name: /Connect test bank/ }))
      await waitFor(() => expect(assign).toHaveBeenCalledWith('https://auth.truelayer-sandbox.com/?x=1'))
    })
    it('explains why the bank connection could not start, and re-enables the button', async () => {
      const user = userEvent.setup(); await mount('admin@demo.local', 'integrations'); set({ demo: false })
      vi.spyOn(api(), 'bankConnectUrl').mockRejectedValueOnce(new Error('TrueLayer not configured')).mockRejectedValueOnce('x')
      const btn = await screen.findByRole('button', { name: /Connect test bank/ })
      await user.click(btn); await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Cannot start bank connection', { description: 'TrueLayer not configured' })); expect(btn).toBeEnabled()
      await user.click(btn); await waitFor(() => expect(toast.error).toHaveBeenLastCalledWith('Cannot start bank connection', { description: undefined }))
      expect(within(btn.closest('[data-slot=card]') as HTMLElement).getByText(/never sent to the browser/)).toBeInTheDocument()
    })
  })
})
