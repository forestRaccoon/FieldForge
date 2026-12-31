import { ok, uuidParam, withErrorHandling } from '@/app/api/_lib/respond'
import { runtimeOf } from '@/app/api/_lib/runtime'

export async function DELETE(request: Request, ctx: { params: Promise<{ wireId: string }> }) {
    return withErrorHandling(async () => {
        const runtime = runtimeOf(request)
        const wireId = uuidParam((await ctx.params).wireId, 'wireId')
        return ok({ project: await runtime.removeWire(wireId) })
    })
}
