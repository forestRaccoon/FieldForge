import { z } from 'zod'
import { UuidSchema } from '@core/models'
import { benchRegistry } from '@core/bench'
import { ok, readJson, withErrorHandling } from '@/app/api/_lib/respond'
import { sessionIdOf, type BenchParams } from '@/app/api/_lib/bench'

const BodySchema = z
    .object({
        pointId: UuidSchema,
        /** presentValue; null — снять запись с приоритета подключения. */
        value: z.number().finite().nullable(),
    })
    .strict()

/** Запись в точку BACnet. Без request.signal: начатая запись доходит до устройства, даже если окно закрыли. */
export async function POST(request: Request, ctx: BenchParams) {
    return withErrorHandling(async () => {
        const id = await sessionIdOf(ctx)
        const { pointId, value } = BodySchema.parse(await readJson(request))
        await benchRegistry.writePoint(id, pointId, value)
        return ok({ written: true })
    })
}
