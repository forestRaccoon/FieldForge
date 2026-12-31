import { z } from 'zod'
import { UuidSchema } from '@core/models'
import { ok, readJson, withErrorHandling } from '@/app/api/_lib/respond'
import { runtimeOf } from '@/app/api/_lib/runtime'

const BodySchema = z.object({ environmentId: UuidSchema.optional(), takeover: z.boolean().optional() }).strict()

/** { environmentId?, takeover? } — одна линия (takeover — забрать её порт у другого проекта); без него — все линии. */
export async function POST(request: Request) {
    return withErrorHandling(async () => {
        const runtime = runtimeOf(request)
        const { environmentId, takeover } = BodySchema.parse(await readJson(request))
        await runtime.connect(environmentId, { takeover })
        return ok({ connections: runtime.requireSnapshot().connections })
    })
}
