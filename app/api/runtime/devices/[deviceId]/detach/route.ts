import { ok, withErrorHandling } from '@/app/api/_lib/respond'
import { runtimeOf, deviceIdOf, type DeviceParams } from '@/app/api/_lib/runtime'

/** Снять все провода устройства: оно остаётся на схеме, но не опрашивается. */
export async function POST(request: Request, ctx: DeviceParams) {
    return withErrorHandling(async () => {
        const runtime = runtimeOf(request)
        return ok({ project: await runtime.detachDevice(await deviceIdOf(ctx)) })
    })
}
