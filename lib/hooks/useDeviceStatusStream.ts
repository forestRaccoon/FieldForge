'use client'

import { useEffect } from 'react'
import { useProjectStore } from '@lib/stores'

// =============================================================================
// ТИПЫ
// =============================================================================

interface StatusEvent {
    type: 'status'
    deviceId: string
    status: {
        state: 'running' | 'stopped' | 'unknown' | 'stale'
        lastReadAt: string | null
        consecutiveFailures: number
        lastError: string | null
    }
}

// =============================================================================
// ХУК
// =============================================================================

/**
 * Подписывается на SSE-поток статусов устройств проекта.
 * Обновляет `deviceRuntime` в сторе по мере поступления событий.
 *
 * Хук не активен, если проект не открыт (fileName === null).
 */
export function useDeviceStatusStream() {
    const fileName = useProjectStore((s) => s.fileName)
    const setDeviceRuntime = useProjectStore((s) => s.setDeviceRuntime)

    useEffect(() => {
        if (!fileName) return

        const url = `/api/projects/${encodeURIComponent(fileName)}/statuses/stream`
        const es = new EventSource(url)

        es.onmessage = (event) => {
            try {
                const data: StatusEvent = JSON.parse(event.data)
                if (data.type !== 'status') return

                // Мапим RunState → connectionState + runState для UI
                const state = data.status.state
                const connectionState =
                    state === 'unknown' || state === 'stale'
                        ? data.status.consecutiveFailures > 0
                            ? 'offline'
                            : 'unknown'
                        : 'online'

                const runState =
                    state === 'running'
                        ? 'running'
                        : state === 'stopped'
                            ? 'stopped'
                            : 'unknown'

                setDeviceRuntime(data.deviceId, {
                    connectionState: connectionState as never,
                    runState: runState as never,
                    lastError: data.status.lastError,
                })
            } catch {
                // игнорируем сбойные события
            }
        }

        es.onerror = () => {
            // EventSource сам пытается переподключиться,
            // но мы не хотим засорять консоль при закрытии проекта.
        }

        return () => {
            es.close()
        }
    }, [fileName, setDeviceRuntime])
}