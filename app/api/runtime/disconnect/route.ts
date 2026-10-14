import { z } from 'zod'
import { UuidSchema } from '@core/models'
import { projectRuntime } from '@core/runtime'
import { ok, readJson, withErrorHandling } from '@/app/api/_lib/respond'
import { checkProject } from '@/app/api/_lib/runtime'

const BodySchema = z.object({ environmentId: UuidSchema.optional() }).strict()

/** { environmentId? } — одна линия; без него — все линии проекта. */
export async function POST(request: Request) {
    return withErrorHandling(async () => {
        checkProject(request)
        const { environmentId } = BodySchema.parse(await readJson(request))
        await projectRuntime.disconnect(environmentId)
        return ok({ connections: projectRuntime.requireProject().connections })
    })
}
