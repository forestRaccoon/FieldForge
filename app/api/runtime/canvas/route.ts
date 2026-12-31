import { ok, readJson, withErrorHandling } from '@/app/api/_lib/respond'
import { runtimeOf } from '@/app/api/_lib/runtime'

/** { host?: { x, y }, notes?: [...] } — положение узла ПК и комментарии схемы. */
export async function PATCH(request: Request) {
    return withErrorHandling(async () => {
        const runtime = runtimeOf(request)
        return ok({ project: await runtime.updateCanvas(await readJson(request)) })
    })
}
