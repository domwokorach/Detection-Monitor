import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { api, getState } from '@/store/app'
import { renderWithProviders, signInDemo } from '@/test/helpers'
import { MerchantIdentity, MerchantPanel, ResolveMerchantDialog } from './merchant'
import { MerchantLogo } from './merchant-logo'

beforeEach(() => { vi.spyOn(toast, 'success').mockReturnValue(1); vi.spyOn(toast, 'error').mockReturnValue(1); vi.spyOn(toast, 'warning').mockReturnValue(1) })

describe('MerchantLogo', () => {
  it('shows a neutral fallback without a verified domain, never guessing a logo', () => {
    renderWithProviders(<MerchantLogo name="Mystery Ltd" />)
    expect(screen.getByRole('img', { name: 'Mystery Ltd (no verified domain)' })).toBeInTheDocument(); expect(document.querySelector('img')).toBeNull()
  })
  it('ignores anything that is not a bare hostname', () => {
    renderWithProviders(<MerchantLogo name="Evil" domain="https://evil.example/x" />)
    expect(screen.getByRole('img', { name: 'Evil (no verified domain)' })).toBeInTheDocument()
  })
  it('falls back (with a different label) when there is no publishable key', () => {
    vi.stubEnv('VITE_LOGO_DEV_PUBLISHABLE_KEY', '')
    renderWithProviders(<MerchantLogo name="Amazon" domain="amazon.co.uk" />)
    expect(screen.getByRole('img', { name: 'Amazon (logo unavailable)' })).toBeInTheDocument()
  })
  describe('with a publishable key', () => {
    beforeEach(() => vi.stubEnv('VITE_LOGO_DEV_PUBLISHABLE_KEY', 'pk_test_abcdefgh'))
    it('loads the logo from Logo.dev for the verified domain with a skeleton until it arrives', () => {
      renderWithProviders(<MerchantLogo name="Amazon" domain="www.amazon.co.uk" size={50} variant="light" />)
      const img = screen.getByAltText('Amazon logo') as HTMLImageElement
      expect(img.src).toContain('img.logo.dev/amazon.co.uk'); expect(img.src).toContain('theme=light'); expect(img.src).toContain('size=40')
      expect(img).toHaveClass('opacity-0')
      fireEvent.load(img); expect(img).toHaveClass('opacity-100')
    })
    it('follows the app theme by default', () => {
      renderWithProviders(<MerchantLogo name="Amazon" domain="amazon.co.uk" size={10} />)
      expect((screen.getByAltText('Amazon logo') as HTMLImageElement).src).toMatch(/theme=(light|dark)/)
    })
    it('swaps to the fallback if the image fails', () => {
      renderWithProviders(<MerchantLogo name="Amazon" domain="amazon.co.uk" />)
      fireEvent.error(screen.getByAltText('Amazon logo'))
      expect(screen.getByRole('img', { name: 'Amazon (logo unavailable)' })).toBeInTheDocument()
    })
    it('treats an already-complete cached image as loaded', () => {
      vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true)
      vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(32)
      renderWithProviders(<MerchantLogo name="Amazon" domain="amazon.co.uk" />)
      expect(screen.getByAltText('Amazon logo')).toHaveClass('opacity-100')
    })
    it('treats a complete but broken cached image as failed', () => {
      vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true)
      vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(0)
      renderWithProviders(<MerchantLogo name="Amazon" domain="amazon.co.uk" />)
      expect(screen.getByRole('img', { name: 'Amazon (logo unavailable)' })).toBeInTheDocument()
    })
  })
})

describe('MerchantIdentity', () => {
  it('shows the counterparty and its verified domain when known', async () => {
    await signInDemo('alerts')
    renderWithProviders(<MerchantIdentity counterparty="Amazon" showDomain />)
    expect(screen.getByText('Amazon')).toBeInTheDocument(); expect(screen.getByText('amazon.co.uk')).toBeInTheDocument()
  })
  it('says there is no verified domain for an unknown counterparty, and hides the line by default', async () => {
    await signInDemo('alerts')
    const { unmount } = renderWithProviders(<MerchantIdentity counterparty="Unknown Co" showDomain />)
    expect(screen.getByText('No verified domain')).toBeInTheDocument(); unmount()
    renderWithProviders(<MerchantIdentity counterparty="Unknown Co" />)
    expect(screen.queryByText('No verified domain')).not.toBeInTheDocument()
  })
})

describe('MerchantPanel', () => {
  it('shows a verified merchant with who confirmed it, and offers no resolve button', async () => {
    await signInDemo('alerts')
    renderWithProviders(<MerchantPanel counterparty="Tesco" />)
    expect(screen.getByText('tesco.com')).toBeInTheDocument(); expect(screen.getByText('Domain verified')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Resolve domain/ })).not.toBeInTheDocument()
    await userEvent.hover(screen.getByText('Domain verified'))
    expect((await screen.findAllByText(/Confirmed by seed on/))[0]).toBeInTheDocument()
  })
  it('explains that logos are not evidence of legitimacy', async () => {
    await signInDemo('alerts')
    renderWithProviders(<MerchantPanel counterparty="Tesco" />)
    await userEvent.hover(screen.getByRole('button', { name: 'About merchant logos' }))
    expect((await screen.findAllByText(/not evidence that a merchant is legitimate or fraudulent/))[0]).toBeInTheDocument()
  })
  it('lets an analyst resolve an unverified merchant from a suggestion', async () => {
    const user = userEvent.setup()
    await signInDemo('alerts')
    renderWithProviders(<MerchantPanel counterparty="Spotify Premium" />)
    expect(screen.getByText('Unresolved')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Resolve domain/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Resolve merchant domain' })
    expect(await within(dialog).findByText('No suggestions found for this name.')).toBeInTheDocument()
    await user.type(within(dialog).getByLabelText('Or enter the domain'), 'spotify-premium.example')
    await user.click(within(dialog).getByRole('button', { name: 'Verify domain' }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Merchant domain verified'))
    await waitFor(() => expect(screen.getByText('spotify-premium.example')).toBeInTheDocument())
    expect(getState().merchants.some(m => m.domain === 'spotify-premium.example')).toBe(true)
  })
})

describe('ResolveMerchantDialog', () => {
  const open = (name: string, onOpenChange = vi.fn()) => renderWithProviders(<ResolveMerchantDialog counterparty={name} open onOpenChange={onOpenChange} />)

  it('searches by merchant name only and lets the analyst pick a candidate', async () => {
    const user = userEvent.setup()
    await signInDemo('alerts')
    const search = vi.spyOn(api(), 'brandSearch')
    const onOpenChange = vi.fn()
    open('Curr', onOpenChange)
    expect(await screen.findByLabelText('Suggested domains')).toBeInTheDocument()
    expect(search).toHaveBeenCalledWith('Curr')
    const verify = screen.getByRole('button', { name: 'Verify domain' })
    expect(verify).toBeDisabled()
    await user.click(screen.getByRole('radio', { name: /Currys/ })); expect(verify).toBeEnabled()
    await user.type(screen.getByLabelText('Or enter the domain'), 'x'); expect(screen.getByLabelText('Suggested domains').querySelector('[data-state=checked]')).toBeNull()
  })
  it('rejects a manual entry that is not a bare domain', async () => {
    const user = userEvent.setup()
    await signInDemo('alerts')
    open('Zed')
    const input = await screen.findByLabelText('Or enter the domain')
    await user.type(input, 'https://zed.example/path')
    expect(input).toHaveAttribute('aria-invalid', 'true'); expect(screen.getByText(/Enter a bare domain/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Verify domain' })).toBeDisabled()
  })
  it('lets the analyst continue manually when the search fails, with the reason shown', async () => {
    await signInDemo('alerts')
    vi.spyOn(api(), 'brandSearch').mockRejectedValue(new Error('Logo.dev unavailable'))
    open('Zed')
    expect(await screen.findByRole('alert')).toHaveTextContent('Logo.dev unavailable. You can still enter a domain manually.')
    vi.spyOn(api(), 'brandSearch').mockRejectedValue('x')
  })
  it('uses a generic message for non-Error failures', async () => {
    await signInDemo('alerts')
    vi.spyOn(api(), 'brandSearch').mockRejectedValue('x')
    open('Zed'); expect(await screen.findByText(/Search failed/)).toBeInTheDocument()
  })
  it('keeps the dialog open if saving fails and closes on cancel', async () => {
    const user = userEvent.setup()
    await signInDemo('alerts')
    const onOpenChange = vi.fn()
    open('Tesco', onOpenChange)
    await screen.findByText(/No suggestions|Suggested/).catch(() => {})
    await user.type(await screen.findByLabelText('Or enter the domain'), 'tesco.com')
    await user.click(screen.getByRole('button', { name: 'Verify domain' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Action failed', { description: 'This merchant already has a verified domain' }))
    expect(onOpenChange).not.toHaveBeenCalledWith(false)
    await user.click(screen.getByRole('button', { name: 'Cancel' })); expect(onOpenChange).toHaveBeenCalledWith(false)
  })
  it('discards a late search response after it closes', async () => {
    await signInDemo('alerts')
    let resolve!: (v: never) => void
    vi.spyOn(api(), 'brandSearch').mockReturnValue(new Promise(r => { resolve = r as never }))
    const { unmount } = open('Late'); unmount()
    await act(async () => { resolve({ query: 'Late', cached: false, candidates: [] } as never) })
  })
})
