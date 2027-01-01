'use client'

import { useEffect } from 'react'
import type { BenchSnapshot } from '@core/models'
import { useBenchStore } from '@lib/stores/bench.store'

const MAX_RETRY_MS = 15_000

/** Поток стенда, пока открыта его страница. Обрыв — переподключение с нарастающей паузой. */
export function useBenchEvents(): void {
    useEffect(() => {
        let source: EventSource | null = null
        let timer: ReturnType<typeof setTimeout> | null = null
        let attempt = 0
        let stopped = false
        const store = useBenchStore.getState

        const connect = () => {
            if (stopped) return
            source = new EventSource('/api/bench/events')
            source.onopen = () => {
                attempt = 0
                store().setStream('open')
            }
            source.onmessage = (message) => {
                try {
                    store().apply(JSON.parse(message.data) as BenchSnapshot)
                } catch {
                    // повреждённый снимок пропускаем — следующий придёт сам
                }
            }
            source.onerror = () => {
                store().setStream('lost')
                if (source?.readyState === EventSource.CLOSED) {
                    source.close()
                    source = null
                    timer = setTimeout(connect, Math.min(1000 * 2 ** attempt++, MAX_RETRY_MS))
                }
            }
        }

        connect()
        return () => {
            stopped = true
            if (timer) clearTimeout(timer)
            source?.close()
            store().setStream('idle')
        }
    }, [])
}
