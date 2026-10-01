import { projectRuntime } from '@core/runtime'
import { ok, readJson, withErrorHandling } from '@/app/api/_lib/respond'
import { checkProject, deviceIdOf, type DeviceParams } from '@/app/api/_lib/runtime'

/** { name?, enabled?, address?, notes? } */
export async function PATCH(request: Request, ctx: DeviceParams) {
    return withErrorHandling(async () => {
        checkProject(request)
        const deviceId = await deviceIdOf(ctx)
        return ok({ project: await projectRuntime.patchDevice(deviceId, await readJson(request)) })
    })
}

export async function DELETE(request: Request, ctx: DeviceParams) {
    return withErrorHandling(async () => {
        checkProject(request)
        return ok({ project: await projectRuntime.removeDevice(await deviceIdOf(ctx)) })
    })
}