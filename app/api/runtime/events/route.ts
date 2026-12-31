import { projectRuntimes } from '@core/runtime'
import { uuidParam } from '@/app/api/_lib/respond'
import { sseResponse } from '@/app/api/_lib/sse'

export const dynamic = 'force-dynamic'

/**
 * ?projectId= — поток событий проекта: первое — snapshot (или closed), дальше изменения.
 * Пока поток открыт хотя бы в одном окне, связь проекта с оборудованием держится.
 */
export function GET(request: Request): Response {
    let projectId: string
    try {
        projectId = uuidParam(new URL(request.url).searchParams.get('projectId') ?? '', 'projectId')
    } catch {
        return new Response('projectId required', { status: 400 })
    }
    return sseResponse(request, (send) => projectRuntimes.subscribe(projectId, send))
}
