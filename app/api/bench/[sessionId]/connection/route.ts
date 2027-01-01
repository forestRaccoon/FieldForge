import { z } from 'zod'
import { benchRegistry } from '@core/bench'
import { ok, readJson, withErrorHandling } from '@/app/api/_lib/respond'
import { sessionIdOf, type BenchParams } from '@/app/api/_lib/bench'

const BodySchema = z.object({ on: z.boolean(), takeover: z.boolean().default(false) }).strict()

/** Включить или отключить связь; takeover — забрать COM-порт у проекта. */
export async function POST(request: Request, ctx: BenchParams) {
    return withErrorHandling(async () => {
        const id = await sessionIdOf(ctx)
        const { on, takeover } = BodySchema.parse(await readJson(request))
        if (on) await benchRegistry.connect(id, takeover)
        else await benchRegistry.disconnect(id)
        return ok({ on })
    })
}
