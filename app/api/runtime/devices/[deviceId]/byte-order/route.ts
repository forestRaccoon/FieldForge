import { z } from 'zod'
import { ok, readJson, withErrorHandling } from '@/app/api/_lib/respond'
import { runtimeOf, deviceIdOf, type DeviceParams } from '@/app/api/_lib/runtime'

/** { byteOrder: { swapBytes, swapWords } | null } — null возвращает порядок из профиля. */
const BodySchema = z.object({ byteOrder: z.unknown() }).strict()

export async function PUT(request: Request, ctx: DeviceParams) {
    return withErrorHandling(async () => {
        const runtime = runtimeOf(request)
        const { byteOrder } = BodySchema.parse(await readJson(request))
        return ok({ project: await runtime.setByteOrder(await deviceIdOf(ctx), byteOrder ?? null) })
    })
}