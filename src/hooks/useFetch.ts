import axios, { CanceledError } from 'axios'
import { useCallback, useEffect, useState } from 'react'
import type z from 'zod'

import { delay } from '@/utilities'

type UseFetchOptions<S extends z.ZodType | undefined = undefined> = {
  ms?: number
  schema?: S
}

type UseFetchResult<T> = {
  data: T | null
  loading: boolean
  error: Error | null
  refetch: () => void
}

// Overload 1: schema provided → type inferred from schema
function useFetch<S extends z.ZodType>(
  url: string,
  options: UseFetchOptions<S> & { schema: S },
): UseFetchResult<z.infer<S>>

// Overload 2: no schema → caller provides T explicitly
function useFetch<T = unknown>(
  url: string,
  options?: { ms?: number },
): UseFetchResult<T>

function useFetch<T = unknown>(
  url: string,
  options: UseFetchOptions<z.ZodType> = {},
): UseFetchResult<T> {
  const { ms = 500, schema } = options

  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState(!!url)
  const [error, setError] = useState<Error | null>(null)
  const [retryCount, setRetryCount] = useState(0)

  const refetch = useCallback(() => {
    setRetryCount((c) => c + 1)
  }, [])

  useEffect(() => {
    if (!url) return

    let ignore = false
    const controller = new AbortController()

    async function fetchData() {
      try {
        setData(null)
        setLoading(true)
        setError(null)

        // Simulates network latency
        if (import.meta.env.DEV) {
          await delay(ms)
        }

        const response = await axios.get<unknown>(url, {
          signal: controller.signal,
        })

        const data = schema
          ? (schema.parse(response.data) as T)
          : (response.data as T)

        if (!ignore) {
          setData(data)
        }
      } catch (error: unknown) {
        if (error instanceof CanceledError || controller.signal.aborted) return
        if (!ignore) {
          setError(error instanceof Error ? error : new Error(String(error)))
        }
      } finally {
        if (!ignore) {
          setLoading(false)
        }
      }
    }
    void fetchData()

    return () => {
      ignore = true
      controller.abort()
    }
  }, [url, ms, schema, retryCount])

  return { data, loading, error, refetch }
}

export default useFetch
