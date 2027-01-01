import { z } from 'zod'
import { BACNET_MAX_INSTANCE, UuidSchema } from '@core/models'
import { benchRegistry } from '@core/bench'
import { ok, readJson, withErrorHandling } from '@/app/api/_lib/respond'
import { sessionIdOf, type BenchParams } from '@/app/api/_lib/bench'

const BodySchema = z
    .object({
        deviceId: UuidSchema,
        objectType: z.number().int().min(0).max(1023),
        instance: z.number().int().min(0).max(BACNET_MAX_INSTANCE),
        value: z.number().finite(),
    })
    .strict()

/** Значение объекта имитатора на сервере BACnet стенда (presentValue входа или relinquishDefault командуемого). */
export async function POST(request: Request, ctx: BenchParams) {
    return withErrorHandling(async () => {
        const id = await sessionIdOf(ctx)
        const { deviceId, objectType, instance, value } = BodySchema.parse(await readJson(request))
        await benchRegistry.setObject(id, deviceId, objectType, instance, value)
        return ok({ set: true })
    })
}
