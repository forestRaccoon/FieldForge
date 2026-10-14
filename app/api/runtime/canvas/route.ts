import { projectRuntime } from '@core/runtime'
import { ok, readJson, withErrorHandling } from '@/app/api/_lib/respond'
import { checkProject } from '@/app/api/_lib/runtime'

/** { host?: { x, y }, notes?: [...] } — положение узла ПК и комментарии схемы. */
export async function PATCH(request: Request) {
    return withErrorHandling(async () => {
        checkProject(request)
        return ok({ project: await projectRuntime.updateCanvas(await readJson(request)) })
    })
}
