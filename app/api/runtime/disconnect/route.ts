import { z } from 'zod'
import { UuidSchema } from '@core/models'
import { ok, readJson, withErrorHandling } from '@/app/api/_lib/respond'
import { runtimeOf } from '@/app/api/_lib/runtime'

const BodySchema = z.object({ environmentId: UuidSchema.optional() }).strict()

/** { environmentId? } — одна линия; без него — все линии проекта. */
export async function POST(request: Request) {
    return withErrorHandling(async () => {
        const runtime = runtimeOf(request)
        const { environmentId } = BodySchema.parse(await readJson(request))
        await runtime.disconnect(environmentId)
        return ok({ connections: runtime.requireSnapshot().connections })
    })
}
