import { projectRuntime } from '@core/runtime'
import { ok, uuidParam, withErrorHandling } from '@/app/api/_lib/respond'
import { checkProject } from '@/app/api/_lib/runtime'

export async function DELETE(request: Request, ctx: { params: Promise<{ wireId: string }> }) {
    return withErrorHandling(async () => {
        checkProject(request)
        const wireId = uuidParam((await ctx.params).wireId, 'wireId')
        return ok({ project: await projectRuntime.removeWire(wireId) })
    })
}
