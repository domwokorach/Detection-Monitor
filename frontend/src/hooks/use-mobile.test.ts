import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useIsMobile } from './use-mobile'

afterEach(() => vi.unstubAllGlobals())

describe('useIsMobile', () => {
  const setup = (width: number) => {
    let onChange: () => void = () => {}
    const remove = vi.fn()
    vi.stubGlobal('innerWidth', width)
    vi.stubGlobal('matchMedia', () => ({ addEventListener: (_: string, cb: () => void) => { onChange = cb }, removeEventListener: remove }))
    return { fire: () => onChange(), remove }
  }
  it('is true below the 768px breakpoint and false at or above it', () => {
    setup(767); expect(renderHook(() => useIsMobile()).result.current).toBe(true)
    setup(768); expect(renderHook(() => useIsMobile()).result.current).toBe(false)
  })
  it('follows viewport changes and unsubscribes on unmount', () => {
    const m = setup(1024)
    const { result, unmount } = renderHook(() => useIsMobile())
    expect(result.current).toBe(false)
    act(() => { vi.stubGlobal('innerWidth', 400); m.fire() })
    expect(result.current).toBe(true)
    unmount(); expect(m.remove).toHaveBeenCalled()
  })
})
