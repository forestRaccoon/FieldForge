import { ok, readJson, withErrorHandling } from '@/app/api/_lib/respond'
import { runtimeOf, deviceIdOf, type DeviceParams } from '@/app/api/_lib/runtime'

/** Имитатор устройства: { running, fault } — состояние, { key, value } — показание. */
export async function POST(request: Request, ctx: DeviceParams) {
    return withErrorHandling(async () => {
        const runtime = runtimeOf(request)
        return ok(await runtime.simulate(await deviceIdOf(ctx), await readJson(request)))
    })
}
