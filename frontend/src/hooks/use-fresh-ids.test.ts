import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useFreshIds } from './use-fresh-ids'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('useFreshIds', () => {
  it('never marks the first load as new', () => {
    const { result } = renderHook(() => useFreshIds(['a', 'b']))
    expect([...result.current]).toEqual([])
  })
  it('marks ids that appear between polls, then clears them after the hold time', () => {
    const { result, rerender } = renderHook(({ ids }) => useFreshIds(ids, 1000), { initialProps: { ids: ['a'] } })
    rerender({ ids: ['a', 'b'] })
    expect([...result.current]).toEqual(['b'])
    rerender({ ids: ['a', 'b', 'c'] })
    expect([...result.current].sort()).toEqual(['b', 'c'])
    act(() => { vi.advanceTimersByTime(1000) })
    expect([...result.current]).toEqual([])
  })
  it('ignores an empty list before any data and does not flag re-seen ids', () => {
    const { result, rerender } = renderHook(({ ids }) => useFreshIds(ids), { initialProps: { ids: [] as string[] } })
    rerender({ ids: [] })
    rerender({ ids: ['a'] })
    expect([...result.current]).toEqual([])
    rerender({ ids: ['a'] })
    expect([...result.current]).toEqual([])
  })
  it('clears pending timers on unmount', () => {
    const { rerender, unmount } = renderHook(({ ids }) => useFreshIds(ids), { initialProps: { ids: ['a'] } })
    rerender({ ids: ['a', 'b'] })
    expect(() => { unmount(); vi.runAllTimers() }).not.toThrow()
  })
})
