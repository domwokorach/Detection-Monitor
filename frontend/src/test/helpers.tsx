import type { ReactElement } from 'react'
import { act, render } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { TooltipProvider } from '@/components/ui/tooltip'
import { SidebarProvider } from '@/components/ui/sidebar'
import { ThemeProvider } from '@/components/theme-provider'
import { enterDemo, logout, navigate } from '@/store/app'
import type { Page } from '@/types'

export const newQueryClient = () => new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } })

/** Renders with the providers `main.tsx` supplies (theme, query client, tooltip, sidebar). */
export function renderWithProviders(ui: ReactElement, qc = newQueryClient()) {
  return { qc, ...render(<ThemeProvider><QueryClientProvider client={qc}><TooltipProvider><SidebarProvider>{ui}</SidebarProvider></TooltipProvider></QueryClientProvider></ThemeProvider>) }
}

/** Signs in to the deterministic in-memory demo backend, the same path the "Explore demo data" button takes. */
export async function signInDemo(page: Page = 'command', email = 'admin@demo.local') {
  await act(async () => { await enterDemo(email); navigate(page) })
}

export const signOutDemo = () => act(() => { logout() })
