import axios, { CanceledError } from 'axios'
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import useFetch from './useFetch'

// ℹ️ Key points:
// vi.useFakeTimers() — controls the setTimeout inside delay(), letting us skip the artificial wait
// vi.advanceTimersByTimeAsync() — advances fake clock AND flushes pending microtasks (axios promises)
// ignore flag + AbortController — the hook guards against stale state; unmount tests verify this
// mockResolvedValue / mockRejectedValue — standard Vitest patterns for mocking axios.get

const mockAxiosGet = (data: unknown) =>
  vi.spyOn(axios, 'get').mockResolvedValue({ data })

describe('useFetch', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  describe('initial state', () => {
    it('returns initial state before fetch completes', () => {
      mockAxiosGet({ id: 1 })
      const { result } = renderHook(() => useFetch('/api/test'))
      expect(result.current.loading).toBe(true)
      expect(result.current.data).toBeNull()
      expect(result.current.error).toBeNull()
    })
  })

  describe('empty URL', () => {
    it('does nothing when url is empty', () => {
      const spy = vi.spyOn(axios, 'get')
      const { result } = renderHook(() => useFetch(''))

      expect(spy).not.toHaveBeenCalled()
      expect(result.current.loading).toBe(false)
      expect(result.current.data).toBeNull()
      expect(result.current.error).toBeNull()
    })
  })

  describe('happy path', () => {
    it('sets data and clears loading on success', async () => {
      const payload = { id: 1, name: 'Alice' }
      mockAxiosGet(payload)

      const { result } = renderHook(() => useFetch<typeof payload>('/api/test'))

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1500)
      })

      expect(result.current.data).toEqual(payload)
      expect(result.current.loading).toBe(false)
      expect(result.current.error).toBeNull()
    })
  })

  describe('error handling', () => {
    it('sets error on non-ok HTTP status', async () => {
      vi.spyOn(axios, 'get').mockRejectedValueOnce(
        Object.assign(new Error('Request failed with status code 404'), {
          response: { status: 404 },
          isAxiosError: true,
        }),
      )

      const { result } = renderHook(() => useFetch('/api/test'))

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1500)
      })

      expect(result.current.error).toBeInstanceOf(Error)
      expect(result.current.error?.message).toMatch(/404/)
      expect(result.current.data).toBeNull()
      expect(result.current.loading).toBe(false)
    })

    it('sets error on network failure', async () => {
      vi.spyOn(axios, 'get').mockRejectedValueOnce(new Error('Network error'))

      const { result } = renderHook(() => useFetch('/api/test'))

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1500)
      })

      expect(result.current.error?.message).toBe('Network error')
      expect(result.current.loading).toBe(false)
    })
  })

  describe('race conditions and cleanup', () => {
    it('does not update state after unmount', () => {
      // No timer advance → axios.get is never called; no mock needed
      const { result, unmount } = renderHook(() => useFetch('/api/test'))

      act(() => {
        unmount()
      })

      // State stays at initial values — no stale setData/setLoading/setError called
      expect(result.current.data).toBeNull()
      expect(result.current.error).toBeNull()
    })

    it('does not expose abort error when unmounted mid-flight', async () => {
      vi.spyOn(axios, 'get').mockImplementationOnce(
        (_, config) =>
          new Promise((_, reject) => {
            if (config?.signal) {
              ;(config.signal as AbortSignal).addEventListener('abort', () => {
                reject(new CanceledError('canceled'))
              })
            }
          }),
      )

      const { result, unmount } = renderHook(() => useFetch('/api/test'))

      await act(async () => {
        vi.advanceTimersByTime(1500)
        unmount()
        await Promise.resolve()
      })

      expect(result.current.error).toBeNull()
    })

    it('aborts the previous request when url changes', async () => {
      const abortSpy = vi.fn()

      // Never resolves — keeps the first request in-flight so abort is observable
      vi.spyOn(axios, 'get').mockImplementation((_, config) => {
        if (config?.signal) {
          ;(config.signal as AbortSignal).addEventListener('abort', abortSpy)
        }
        return new Promise(() => {
          // intentionally empty: simulate a hanging request
        })
      })

      const { rerender } = renderHook(({ url }) => useFetch(url), {
        initialProps: { url: '/api/first' },
      })

      // Advance clock (sync), flush microtasks so axios.get is called and listener attached,
      // then rerender — ensuring abort fires AFTER the listener is registered
      await act(async () => {
        vi.advanceTimersByTime(1500)
        await Promise.resolve()
        rerender({ url: '/api/second' })
      })

      expect(abortSpy).toHaveBeenCalled()
    })
  })

  describe('delay parameter', () => {
    it('does not fetch before the delay elapses', () => {
      const ms = 3000
      const spy = mockAxiosGet({})

      renderHook(() => useFetch('/api/test', { ms }))

      act(() => {
        vi.advanceTimersByTime(ms - 1)
      })

      expect(spy).not.toHaveBeenCalled()
    })

    it('fetches after the delay elapses', async () => {
      const ms = 3000
      const spy = mockAxiosGet({})

      renderHook(() => useFetch('/api/test', { ms }))

      await act(async () => {
        // Advance past the delay and flush microtasks to trigger axios.get
        await vi.advanceTimersByTimeAsync(ms + 1)
      })

      expect(spy).toHaveBeenCalledOnce()
    })
  })
})
