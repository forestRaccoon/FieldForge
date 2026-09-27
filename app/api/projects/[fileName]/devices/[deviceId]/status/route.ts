import { NextResponse } from 'next/server'
import { sessionRegistry } from '@/app/api/_lib/sessionRegistry'
import { ok, fail, withErrorHandling } from '@/app/api/_lib/respond'

export async function GET(
    request: Request,
    { params }: { params: Promise<{ fileName: string; deviceId: string }> }
): Promise<NextResponse> {
    return withErrorHandling(async () => {
        const { fileName, deviceId } = await params
        const decoded = decodeURIComponent(fileName)

        const manager = sessionRegistry.get(decoded)
        if (!manager) {
            return fail(
                'session-not-open',
                `Сессия проекта не открыта: ${decoded}`,
                409
            )
        }

        const state = manager.getDeviceState(deviceId)
        if (!state) {
            return fail('device-not-found', `Устройство не найдено: ${deviceId}`, 404)
        }

        return ok({
            deviceId,
            status: state.lastStatus,
        })
    })
}