import { projectRuntime } from '@core/runtime'
import { ok, withErrorHandling } from '@/app/api/_lib/respond'
import { checkProject, deviceIdOf, type DeviceParams } from '@/app/api/_lib/runtime'

/** Снять все провода устройства: оно остаётся на схеме, но не опрашивается. */
export async function POST(request: Request, ctx: DeviceParams) {
    return withErrorHandling(async () => {
        checkProject(request)
        return ok({ project: await projectRuntime.detachDevice(await deviceIdOf(ctx)) })
    })
}
