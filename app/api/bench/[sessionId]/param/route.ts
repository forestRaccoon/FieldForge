import { z } from 'zod'
import { UuidSchema } from '@core/models'
import { benchRegistry } from '@core/bench'
import { ok, readJson, withErrorHandling } from '@/app/api/_lib/respond'
import { sessionIdOf, type BenchParams } from '@/app/api/_lib/bench'

const BodySchema = z
    .object({
        deviceId: UuidSchema,
        key: z.string().min(1).max(200),
        /** Каноническое значение параметра (как в проекте): число или строка. */
        value: z.union([z.number().finite(), z.string().max(1000)]),
    })
    .strict()

/** Параметр имитатора на сервере стенда — в единицах профиля (частота, ток…). */
export async function POST(request: Request, ctx: BenchParams) {
    return withErrorHandling(async () => {
        const id = await sessionIdOf(ctx)
        const { deviceId, key, value } = BodySchema.parse(await readJson(request))
        await benchRegistry.setParameter(id, deviceId, key, value)
        return ok({ set: true })
    })
}
