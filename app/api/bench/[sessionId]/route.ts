import { benchRegistry } from '@core/bench'
import { ok, withErrorHandling } from '@/app/api/_lib/respond'
import { readObject, sessionIdOf, type BenchParams } from '@/app/api/_lib/bench'

/** Настройки целиком без id: другой порт или адрес — переподключение, опросы и таймаут — на ходу. */
export async function PATCH(request: Request, ctx: BenchParams) {
    return withErrorHandling(async () => {
        const id = await sessionIdOf(ctx)
        return ok({ session: await benchRegistry.update(id, await readObject(request)) })
    })
}

export async function DELETE(_request: Request, ctx: BenchParams) {
    return withErrorHandling(async () => {
        await benchRegistry.remove(await sessionIdOf(ctx))
        return ok({ deleted: true })
    })
}
