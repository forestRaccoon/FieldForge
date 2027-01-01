import { z } from 'zod'
import { MODBUS_AREAS, MODBUS_MAX_ADDRESS } from '@core/models'
import { benchRegistry } from '@core/bench'
import { ok, readJson, withErrorHandling } from '@/app/api/_lib/respond'
import { sessionIdOf, type BenchParams } from '@/app/api/_lib/bench'

const BodySchema = z
    .object({
        unit: z.number().int().min(0).max(255),
        area: z.enum(MODBUS_AREAS),
        address: z.number().int().min(0).max(MODBUS_MAX_ADDRESS),
        /** Слова регистров (функция 06 или 16) или один бит 0/1 (функция 05). */
        values: z.array(z.number().int().min(0).max(0xffff)).min(1).max(123),
        multiple: z.boolean().default(false),
    })
    .strict()

/** Без request.signal: начатая запись доходит до устройства, даже если окно закрыли. */
export async function POST(request: Request, ctx: BenchParams) {
    return withErrorHandling(async () => {
        const id = await sessionIdOf(ctx)
        await benchRegistry.write(id, BodySchema.parse(await readJson(request)))
        return ok({ written: true })
    })
}
