import { ok, withErrorHandling } from '@/app/api/_lib/respond'
import { runtimeOf } from '@/app/api/_lib/runtime'

export async function POST(request: Request) {
    return withErrorHandling(async () => {
        const runtime = runtimeOf(request)
        return ok({ project: await runtime.redo() })
    })
}
