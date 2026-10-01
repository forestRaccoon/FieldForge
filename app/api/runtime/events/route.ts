import { projectRuntime } from '@core/runtime'
import { sseResponse } from '@/app/api/_lib/sse'

export const dynamic = 'force-dynamic'

/**
 * Первое событие — snapshot (или closed), дальше изменения.
 * Пока поток открыт хотя бы в одной вкладке, связь с оборудованием держится.
 */
export function GET(request: Request): Response {
    return sseResponse(request, (send) => {
        const snapshot = projectRuntime.getSnapshot()
        send(snapshot ? { type: 'snapshot', snapshot } : { type: 'closed' })
        return projectRuntime.subscribe(send)
    })
}