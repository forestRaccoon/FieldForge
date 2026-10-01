import { projectRuntime } from '@core/runtime'
import { ok, withErrorHandling } from '@/app/api/_lib/respond'
import { checkProject, deviceIdOf, type DeviceParams } from '@/app/api/_lib/runtime'

export async function POST(request: Request, ctx: DeviceParams) {
    return withErrorHandling(async () => {
        checkProject(request)
        return ok(await projectRuntime.identify(await deviceIdOf(ctx), request.signal))
    })
}