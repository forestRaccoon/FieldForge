import { benchRegistry } from '@core/bench'
import { ok, withErrorHandling } from '@/app/api/_lib/respond'
import { sessionIdOf, type BenchParams } from '@/app/api/_lib/bench'

/** Who-Is по подсети подключения BACnet/IP; найденные устройства приходят в состоянии стенда. */
export async function POST(request: Request, ctx: BenchParams) {
    return withErrorHandling(async () => {
        return ok({ found: await benchRegistry.discover(await sessionIdOf(ctx), request.signal) })
    })
}
