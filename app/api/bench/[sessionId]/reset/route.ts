import { benchRegistry } from '@core/bench'
import { ok, withErrorHandling } from '@/app/api/_lib/respond'
import { sessionIdOf, type BenchParams } from '@/app/api/_lib/bench'

/** Счётчики опросов и журнал обмена — с нуля. */
export async function POST(_request: Request, ctx: BenchParams) {
    return withErrorHandling(async () => {
        await benchRegistry.reset(await sessionIdOf(ctx))
        return ok({ reset: true })
    })
}
