import { NextResponse } from 'next/server'
import { sessionRegistry } from '@/app/api/_lib/sessionRegistry'
import { ok, fail, withErrorHandling } from '@/app/api/_lib/respond'

export async function GET(
    request: Request,
    { params }: { params: Promise<{ fileName: string }> }
): Promise<NextResponse> {
    return withErrorHandling(async () => {
        const { fileName } = await params
        const decoded = decodeURIComponent(fileName)

        const manager = sessionRegistry.get(decoded)
        if (!manager) {
            return fail(
                'session-not-open',
                `Сессия проекта не открыта: ${decoded}`,
                409
            )
        }

        const statuses = manager.getAllStatuses()

        return ok({
            fileName: decoded,
            connectionState: manager.getConnectionState(),
            transportDescription: manager.getTransportDescription(),
            deviceStatuses: statuses.map(({ deviceId, status }) => ({
                deviceId,
                state: status.state,
                lastReadAt: status.lastReadAt,
                consecutiveFailures: status.consecutiveFailures,
                lastError: status.lastError,
            })),
        })
    })
}