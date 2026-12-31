import { ok, withErrorHandling } from '@/app/api/_lib/respond'
import { runtimeOf, deviceIdOf, type DeviceParams } from '@/app/api/_lib/runtime'

export async function POST(request: Request, ctx: DeviceParams) {
    return withErrorHandling(async () => {
        const runtime = runtimeOf(request)
        return ok(await runtime.identify(await deviceIdOf(ctx), request.signal))
    })
}