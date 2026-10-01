import { z } from 'zod'
import { projectRuntime } from '@core/runtime'
import { ok, readJson, withErrorHandling } from '@/app/api/_lib/respond'
import { checkProject, deviceIdOf, type DeviceParams } from '@/app/api/_lib/runtime'

const BodySchema = z.object({ profileRef: z.string().min(1).nullable() }).strict()

/** Смена профиля сбрасывает значения и переопределения порядка байт. */
export async function PUT(request: Request, ctx: DeviceParams) {
    return withErrorHandling(async () => {
        checkProject(request)
        const { profileRef } = BodySchema.parse(await readJson(request))
        return ok({ project: await projectRuntime.assignProfile(await deviceIdOf(ctx), profileRef) })
    })
}