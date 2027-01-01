import { z } from 'zod'
import { BacnetIpAddressSchema } from '@core/models'
import { benchRegistry } from '@core/bench'
import { ok, readJson, withErrorHandling } from '@/app/api/_lib/respond'
import { sessionIdOf, type BenchParams } from '@/app/api/_lib/bench'

const BodySchema = z.object({ device: BacnetIpAddressSchema }).strict()

/** Объекты устройства BACnet (object-list) с их objectName. Окно закрыли — чтение прекращается. */
export async function POST(request: Request, ctx: BenchParams) {
    return withErrorHandling(async () => {
        const id = await sessionIdOf(ctx)
        const { device } = BodySchema.parse(await readJson(request))
        return ok(await benchRegistry.browse(id, device, request.signal))
    })
}
