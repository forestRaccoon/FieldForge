import { z } from 'zod'
import { UuidSchema } from '@core/models'
import { ok, readJson, withErrorHandling } from '@/app/api/_lib/respond'
import { runtimeOf } from '@/app/api/_lib/runtime'

const BodySchema = z.object({ environmentId: UuidSchema }).strict()

/** Обнулить счётчики обмена линии; новые придут событием diagnostics. */
export async function POST(request: Request) {
    return withErrorHandling(async () => {
        const runtime = runtimeOf(request)
        const { environmentId } = BodySchema.parse(await readJson(request))
        runtime.resetDiagnostics(environmentId)
        return ok({ reset: true })
    })
}
