import { ok, readJson, withErrorHandling } from '@/app/api/_lib/respond'
import { runtimeOf } from '@/app/api/_lib/runtime'

export async function PATCH(request: Request) {
    return withErrorHandling(async () => {
        const runtime = runtimeOf(request)
        return ok({ project: await runtime.updateMeta(await readJson(request)) })
    })
}