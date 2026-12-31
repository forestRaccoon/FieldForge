import { ok, readJson, withErrorHandling } from '@/app/api/_lib/respond'
import { runtimeOf, deviceIdOf, type DeviceParams } from '@/app/api/_lib/runtime'

/** { section } или { keys }. Уход со страницы отменяет ещё не начатые запросы. */
export async function POST(request: Request, ctx: DeviceParams) {
    return withErrorHandling(async () => {
        const runtime = runtimeOf(request)
        const deviceId = await deviceIdOf(ctx)
        return ok(await runtime.read(deviceId, await readJson(request), request.signal))
    })
}