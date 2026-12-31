import { ok, readJson, withErrorHandling } from '@/app/api/_lib/respond'
import { runtimeOf, deviceIdOf, type DeviceParams } from '@/app/api/_lib/runtime'

/** { name?, enabled?, address?, notes? } */
export async function PATCH(request: Request, ctx: DeviceParams) {
    return withErrorHandling(async () => {
        const runtime = runtimeOf(request)
        const deviceId = await deviceIdOf(ctx)
        return ok({ project: await runtime.patchDevice(deviceId, await readJson(request)) })
    })
}

export async function DELETE(request: Request, ctx: DeviceParams) {
    return withErrorHandling(async () => {
        const runtime = runtimeOf(request)
        return ok({ project: await runtime.removeDevice(await deviceIdOf(ctx)) })
    })
}