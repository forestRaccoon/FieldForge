import { z } from 'zod'
import { projectRuntime } from '@core/runtime'
import { ok, readJson, withErrorHandling } from '@/app/api/_lib/respond'
import { checkProject, deviceIdOf, type DeviceParams } from '@/app/api/_lib/runtime'

/** { byteOrder: { swapBytes, swapWords } | null } — null возвращает порядок из профиля. */
const BodySchema = z.object({ byteOrder: z.unknown() }).strict()

export async function PUT(request: Request, ctx: DeviceParams) {
    return withErrorHandling(async () => {
        checkProject(request)
        const { byteOrder } = BodySchema.parse(await readJson(request))
        return ok({ project: await projectRuntime.setByteOrder(await deviceIdOf(ctx), byteOrder ?? null) })
    })
}