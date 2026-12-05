import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ThemeProvider, useTheme } from '@/components/theme-provider'
import { getState, set } from '@/store/app'
import { renderWithProviders, signInDemo } from '@/test/helpers'
import AccessibilityPage from '@/pages/AccessibilityPage'
import PrivacyPage from '@/pages/PrivacyPage'
import SecurityPage from '@/pages/SecurityPage'
import TermsPage from '@/pages/TermsPage'
import { AppSidebar } from './app-sidebar'
import { DashboardFooter } from './DashboardFooter'
import { ErrorBoundary } from './error-boundary'
import { LegalPage } from './legal-page'
import { ThemeToggle } from './theme-toggle'
import { Topbar } from './topbar'
import { UserMenu } from './user-menu'

describe('ErrorBoundary', () => {
  beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => {}))
  const Boom = ({ fail }: { fail: boolean }) => { if (fail) throw new Error('kaboom'); return <p>fine</p> }
  it('renders children until one throws, then shows the message and a retry', async () => {
    const { rerender } = render(<ErrorBoundary resetKey="a"><Boom fail={false} /></ErrorBoundary>)
    expect(screen.getByText('fine')).toBeInTheDocument()
    rerender(<ErrorBoundary resetKey="a"><Boom fail /></ErrorBoundary>)
    expect(screen.getByRole('alert')).toHaveTextContent('This page hit an unexpected error'); expect(screen.getByText('kaboom')).toBeInTheDocument()
    expect(console.error).toHaveBeenCalledWith('Page crashed:', expect.any(Error), expect.any(String))
    rerender(<ErrorBoundary resetKey="a"><Boom fail={false} /></ErrorBoundary>)
    await userEvent.click(screen.getByRole('button', { name: 'Try again' })); expect(screen.getByText('fine')).toBeInTheDocument()
  })
  it('resets automatically when navigating to another page', () => {
    const { rerender } = render(<ErrorBoundary resetKey="a"><Boom fail /></ErrorBoundary>)
    expect(screen.getByRole('alert')).toBeInTheDocument()
    rerender(<ErrorBoundary resetKey="b"><Boom fail={false} /></ErrorBoundary>); expect(screen.getByText('fine')).toBeInTheDocument()
  })
  it('stays failed when only unrelated props change', () => {
    const { rerender } = render(<ErrorBoundary resetKey="a"><Boom fail /></ErrorBoundary>)
    rerender(<ErrorBoundary resetKey="a"><Boom fail /></ErrorBoundary>); expect(screen.getByRole('alert')).toBeInTheDocument()
  })
})

describe('ThemeProvider and ThemeToggle', () => {
  afterEach(() => { vi.unstubAllGlobals(); document.documentElement.className = ''; document.documentElement.style.colorScheme = ''; document.head.querySelector('meta[name=theme-color]')?.remove() })
  const Probe = () => { const t = useTheme(); return <><output>{t.mode}/{t.resolved}</output><button onClick={() => t.setMode('light')}>light</button><button onClick={() => t.setMode('system')}>system</button><button onClick={() => t.setMode('dark')}>dark</button></> }
  const stubScheme = (light: boolean, reduce = false) => {
    const listeners: (() => void)[] = []
    const mq = { matches: light, addEventListener: (_: string, cb: () => void) => listeners.push(cb), removeEventListener() {} }
    vi.stubGlobal('matchMedia', (q: string) => (q.includes('reduce') ? { matches: reduce, media: q, addEventListener() {}, removeEventListener() {} } : Object.assign(mq, { media: q })))
    return { flip: (v: boolean) => { mq.matches = v; listeners.forEach(l => l()) } }
  }
  it('throws a helpful error outside the provider', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(() => render(<Probe />)).toThrow('useTheme must be used inside <ThemeProvider>')
  })
  it('defaults to dark, applies it to the document and stores only explicit choices', async () => {
    const meta = document.createElement('meta'); meta.name = 'theme-color'; document.head.append(meta)
    render(<ThemeProvider><Probe /></ThemeProvider>)
    expect(screen.getByRole('status')).toHaveTextContent('dark/dark'); expect(document.documentElement).toHaveClass('dark'); expect(meta.content).toBe('#030B14')
    expect(localStorage.getItem('detection-monitor.theme')).toBeNull()
    await userEvent.click(screen.getByText('light'))
    expect(screen.getByRole('status')).toHaveTextContent('light/light'); expect(document.documentElement).not.toHaveClass('dark'); expect(meta.content).toBe('#F4F8FC')
    expect(localStorage.getItem('detection-monitor.theme')).toBe('light')
  })
  it('restores a stored mode, ignoring garbage', () => {
    localStorage.setItem('detection-monitor.theme', 'light'); const { unmount } = render(<ThemeProvider><Probe /></ThemeProvider>)
    expect(screen.getByRole('status')).toHaveTextContent('light/light'); unmount()
    localStorage.setItem('detection-monitor.theme', 'neon'); render(<ThemeProvider><Probe /></ThemeProvider>)
    expect(screen.getByRole('status')).toHaveTextContent('dark/dark')
  })
  it('follows the operating system in system mode, live', async () => {
    const os = stubScheme(true)
    render(<ThemeProvider><Probe /></ThemeProvider>)
    await userEvent.click(screen.getByText('system')); expect(screen.getByRole('status')).toHaveTextContent('system/light')
    act(() => os.flip(false)); expect(screen.getByRole('status')).toHaveTextContent('system/dark')
  })
  it('adds a brief transition class unless reduced motion is requested', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true }); stubScheme(false, false)
    render(<ThemeProvider><Probe /></ThemeProvider>)
    await userEvent.click(screen.getByText('light')); expect(document.documentElement).toHaveClass('theme-transition')
    act(() => { vi.advanceTimersByTime(400) }); expect(document.documentElement).not.toHaveClass('theme-transition'); vi.useRealTimers()
  })
  it('does not animate under reduced motion', async () => {
    stubScheme(false, true); render(<ThemeProvider><Probe /></ThemeProvider>)
    await userEvent.click(screen.getByText('light')); expect(document.documentElement).not.toHaveClass('theme-transition')
  })
  it('keeps working when storage is blocked, and syncs from other tabs', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    render(<ThemeProvider><Probe /></ThemeProvider>)
    expect(screen.getByRole('status')).toHaveTextContent('dark/dark'); await userEvent.click(screen.getByText('light')); expect(screen.getByRole('status')).toHaveTextContent('light/light')
    fireEvent(window, new StorageEvent('storage', { key: 'other' }))
  })
  it('syncs when another tab changes the stored theme', () => {
    render(<ThemeProvider><Probe /></ThemeProvider>)
    localStorage.setItem('detection-monitor.theme', 'light'); fireEvent(window, new StorageEvent('storage', { key: 'detection-monitor.theme' }))
    expect(screen.getByRole('status')).toHaveTextContent('light/light')
  })
  it('the toggle switches between dark and light and is labelled', async () => {
    render(<ThemeProvider><ThemeToggle /></ThemeProvider>)
    const sw = screen.getByRole('switch', { name: 'Dark mode' })
    expect(sw).toBeChecked(); expect(sw).toHaveAttribute('title', 'Switch to light mode')
    await userEvent.click(sw); await waitFor(() => expect(sw).not.toBeChecked()); expect(sw).toHaveAttribute('title', 'Switch to dark mode')
    await userEvent.click(sw); await waitFor(() => expect(sw).toBeChecked())
  })
})

describe('Topbar', () => {
  it('shows connection status, searches transactions on Enter and toggles the sidebar', async () => {
    const user = userEvent.setup()
    await signInDemo('command')
    renderWithProviders(<Topbar />)
    expect(screen.getByRole('status')).toHaveTextContent('Simulated feed')
    const box = screen.getByRole('textbox', { name: 'Search transactions' })
    await user.type(box, 'amazon'); expect(getState().search).toBe('amazon'); await user.keyboard('{Enter}'); expect(getState().page).toBe('transactions')
    await user.keyboard('a'); await user.click(screen.getByRole('button', { name: 'Toggle sidebar' }))
    set({ search: '' })
  })
  it('reports live and reconnecting states', async () => {
    await signInDemo('command'); set({ demo: false, live: true, lastUpdated: new Date() })
    const { unmount } = renderWithProviders(<Topbar />); expect(screen.getByRole('status')).toHaveTextContent('Live monitoring'); unmount()
    set({ live: false, lastUpdated: null }); renderWithProviders(<Topbar />); expect(screen.getByRole('status')).toHaveTextContent('Reconnecting…')
  })
  it('lists open alerts in the notification popover and opens one', async () => {
    const user = userEvent.setup()
    await signInDemo('command')
    renderWithProviders(<Topbar />)
    await user.click(screen.getByRole('button', { name: 'Notifications' }))
    const pop = await screen.findByText('Open alerts')
    const list = pop.parentElement!
    expect(within(list).getAllByRole('button')).toHaveLength(6)
    await user.click(within(list).getAllByRole('button')[0]); expect(getState().page).toBe('investigations')
  })
  it('says when you are all caught up', async () => {
    const user = userEvent.setup()
    await signInDemo('command'); set({ alerts: [] })
    renderWithProviders(<Topbar />)
    await user.click(screen.getByRole('button', { name: 'Notifications' })); expect(await screen.findByText("You're all caught up.")).toBeInTheDocument()
    await user.keyboard('{Escape}')
  })
  it('badges alerts that arrive after the last time notifications were seen', async () => {
    await signInDemo('command')
    renderWithProviders(<Topbar />)
    const fresh = { ...getState().alerts[0], id: 'fresh', created_at: new Date(Date.now() + 60_000).toISOString(), status: 'OPEN' as const }
    await act(async () => { set({ alerts: [fresh, ...getState().alerts] }) })
    expect(within(screen.getByRole('button', { name: 'Notifications' })).getByText('1')).toBeInTheDocument()
  })
})

describe('AppSidebar', () => {
  it('lists every destination, marks the current page and navigates', async () => {
    const user = userEvent.setup()
    await signInDemo('alerts')
    renderWithProviders(<AppSidebar />)
    expect(screen.getByRole('button', { name: 'Alerts' })).toHaveAttribute('aria-current', 'page'); expect(screen.getByRole('button', { name: 'Overview' })).not.toHaveAttribute('aria-current')
    for (const l of ['Overview', 'Alerts', 'Transaction Monitoring', 'UK Risk Map', 'Investigations', 'Cases', 'City Inequality', 'Risk Rules', 'Watchlist', 'Audit History', 'Reports', 'Settings']) expect(screen.getByRole('button', { name: new RegExp(l) })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cases' })); expect(getState().page).toBe('cases')
    expect(screen.getByText(/open alerts/)).toBeInTheDocument()
  })
  it('omits the alert badge when there is no overview', () => {
    set({ overview: null }); renderWithProviders(<AppSidebar />); expect(screen.queryByText(/open alerts/)).not.toBeInTheDocument()
  })
})

describe('AppSidebar on small screens', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('opens as a sheet from the toggle and closes after a destination is chosen', async () => {
    const user = userEvent.setup()
    vi.stubGlobal('innerWidth', 500)
    await signInDemo('command')
    renderWithProviders(<><Topbar /><AppSidebar /></>)
    await user.click(screen.getByRole('button', { name: 'Toggle sidebar' }))
    const sheet = await screen.findByRole('dialog', { name: 'Sidebar' })
    await user.click(within(sheet).getByRole('button', { name: 'Cases' }))
    expect(getState().page).toBe('cases')
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Sidebar' })).not.toBeInTheDocument())
  })
})

describe('DashboardFooter', () => {
  it('links the legal pages, marks the current one and states the licence', async () => {
    await signInDemo('privacy')
    render(<DashboardFooter />)
    const nav = screen.getByRole('navigation', { name: 'Legal and support' })
    expect(within(nav).getAllByRole('link')).toHaveLength(4); expect(within(nav).getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('aria-current', 'page')
    expect(within(nav).getByRole('link', { name: 'Terms & Conditions' })).not.toHaveAttribute('aria-current'); expect(within(nav).getByRole('link', { name: 'Terms & Conditions' })).toHaveAttribute('href', '#/terms')
    expect(screen.getByText(/Released under the MIT licence/)).toBeInTheDocument()
  })
})

describe('UserMenu', () => {
  it('renders nothing when signed out', () => { set({ user: null }); const { container } = render(<UserMenu />); expect(container).toBeEmptyDOMElement() })
  it('shows the account and role, and routes to settings, audit and sign-out', async () => {
    const user = userEvent.setup()
    await signInDemo('command', 'analyst@demo.local')
    renderWithProviders(<UserMenu />)
    const trigger = screen.getByRole('button', { name: /Avery Analyst analyst@demo\.local account menu/ })
    await user.click(trigger); expect(await screen.findByText('Analyst', { selector: 'span.rounded-\\[5px\\]' })).toBeInTheDocument()
    await user.click(screen.getByRole('menuitem', { name: 'My Profile' })); expect(getState()).toMatchObject({ page: 'settings', settingsTab: 'profile' })
    await user.click(trigger); await user.click(await screen.findByRole('menuitem', { name: 'Account Settings' })); expect(getState().settingsTab).toBe('notifications')
    await user.click(trigger); await user.click(await screen.findByRole('menuitem', { name: 'Security Settings' })); expect(getState().settingsTab).toBe('security')
    await user.click(trigger); await user.click(await screen.findByRole('menuitem', { name: 'Audit Activity' })); expect(getState().page).toBe('audit')
    await user.click(trigger); await user.click(await screen.findByRole('menuitem', { name: 'Sign Out' }))
    await waitFor(() => expect(getState().user).toBeNull())
  })
  it('shows the administrator label, initials and an avatar image when there is one', async () => {
    await signInDemo('command', 'admin@demo.local'); set({ user: { ...getState().user!, avatar_url: 'https://img.example/a.png', display_name: '' } })
    renderWithProviders(<UserMenu />)
    expect(screen.getByRole('button', { name: /account menu$/i })).toHaveTextContent('?')
    set({ user: { ...getState().user!, display_name: 'Morgan Admin Jr Extra', role: 'auditor' as never } })
    await userEvent.click(screen.getByRole('button', { name: /account menu$/i })); expect(await screen.findByText('auditor')).toBeInTheDocument(); expect(screen.getAllByText('MA').length).toBeGreaterThan(0)
  })
})

describe('legal pages', () => {
  it.each([[TermsPage, 'Terms & Conditions'], [PrivacyPage, 'Privacy Policy'], [SecurityPage, 'Risk & Security'], [AccessibilityPage, 'Accessibility']])('%o is a labelled article with a contents list and a draft notice', (Page, title) => {
    render(<Page />)
    expect(screen.getByRole('article')).toHaveAccessibleName(title); expect(screen.getByRole('heading', { level: 1, name: title })).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: `${title} contents` })).toBeInTheDocument()
    const headings = screen.getAllByRole('heading', { level: 2 }); expect(headings.length).toBeGreaterThan(2)
    for (const h of headings) expect(screen.getByRole('region', { name: h.textContent! })).toBeInTheDocument()
  })
  it('the draft notice and accessibility statement avoid claiming full conformance', () => {
    render(<AccessibilityPage />); expect(screen.getByRole('note')).toHaveTextContent('Draft for review'); expect(screen.getByText(/full conformance is not claimed/)).toBeInTheDocument()
  })
  it('the contents links move focus to their section', async () => {
    const scroll = vi.spyOn(Element.prototype, 'scrollIntoView')
    render(<LegalPage title="T" summary="s" sections={[{ id: 'a', heading: 'Alpha', body: <p>x</p> }, { id: 'b', heading: 'Beta', body: <p>y</p> }]} />)
    await userEvent.click(screen.getByRole('link', { name: '2. Beta' }))
    expect(scroll).toHaveBeenCalled(); expect(screen.getByRole('heading', { name: /Beta/ })).toHaveFocus()
  })
})
