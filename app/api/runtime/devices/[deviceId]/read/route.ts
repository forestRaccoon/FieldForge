import { projectRuntime } from '@core/runtime'
import { ok, readJson, withErrorHandling } from '@/app/api/_lib/respond'
import { checkProject, deviceIdOf, type DeviceParams } from '@/app/api/_lib/runtime'

/** { section } или { keys }. Уход со страницы отменяет ещё не начатые запросы. */
export async function POST(request: Request, ctx: DeviceParams) {
    return withErrorHandling(async () => {
        checkProject(request)
        const deviceId = await deviceIdOf(ctx)
        return ok(await projectRuntime.read(deviceId, await readJson(request), request.signal))
    })
}