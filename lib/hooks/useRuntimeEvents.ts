'use client'

import { useEffect } from 'react'
import type { RuntimeEvent } from '@core/runtime/types'
import { useProjectStore } from '@lib/stores/project.store'

const MAX_RETRY_MS = 15_000

/**
 * Поток событий проекта. Пока он открыт, сервер держит связь проекта с оборудованием.
 * Обрывы: EventSource переподключается сам; если браузер закрыл поток окончательно —
 * переподключаемся вручную с нарастающей паузой.
 */
export function useRuntimeEvents(projectId: string | null): void {
    useEffect(() => {
        if (!projectId) return

        const store = useProjectStore.getState()
        let source: EventSource | null = null
        let timer: ReturnType<typeof setTimeout> | null = null
        let attempt = 0
        let stopped = false

        const connect = () => {
            if (stopped) return
            store.setStreamState(attempt === 0 ? 'connecting' : 'lost')
            source = new EventSource(`/api/runtime/events?projectId=${encodeURIComponent(projectId)}`)

            source.onopen = () => {
                attempt = 0
                useProjectStore.getState().setStreamState('open')
            }

            source.onmessage = (message) => {
                try {
                    useProjectStore.getState().applyEvent(JSON.parse(message.data) as RuntimeEvent)
                } catch {
                    // повреждённое событие пропускаем
                }
            }

            source.onerror = () => {
                useProjectStore.getState().setStreamState('lost')
                if (source?.readyState === EventSource.CLOSED) {
                    source.close()
                    source = null
                    const delay = Math.min(1000 * 2 ** attempt, MAX_RETRY_MS)
                    attempt++
                    timer = setTimeout(connect, delay)
                }
            }
        }

        connect()

        return () => {
            stopped = true
            if (timer) clearTimeout(timer)
            source?.close()
            useProjectStore.getState().setStreamState('idle')
        }
    }, [projectId])
}