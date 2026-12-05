import { renderHook } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { useCountUp } from './animated-value'

// Motion reads the preference once per module instance, so this lives in its own file.
it('useCountUp jumps straight to the value under prefers-reduced-motion', () => {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }))
  const { result } = renderHook(() => useCountUp(77))
  expect(result.current.shown).toBe(77)
  vi.unstubAllGlobals()
})
