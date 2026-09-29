import { NextResponse } from 'next/server'
import { z } from 'zod'
import { ProjectDeviceSchema } from '@core/models'
import { sessionRegistry } from '@/app/api/_lib/sessionRegistry'
import { ok, fail, withErrorHandling } from '@/app/api/_lib/respond'
import { createLogger } from '@core/utils/logger'

const log = createLogger('DeviceReconnect')

const BodySchema = z.object({
    device: ProjectDeviceSchema,
})

export async function POST(
    request: Request,
    { params }: { params: Promise<{ fileName: string; deviceId: string }> }
): Promise<NextResponse> {
    return withErrorHandling(async () => {
        const { fileName, deviceId } = await params
        const decoded = decodeURIComponent(fileName)

        const manager = sessionRegistry.get(decoded)
        if (!manager) {
            return fail('session-not-open', `Сессия проекта не открыта: ${decoded}`, 409)
        }

        const body = await request.json()
        const input = BodySchema.parse(body)

        try {
            await manager.ensureDeviceSessionFromFrontend(input.device)
        } catch (e) {
            log.warn(`ensureDeviceSessionFromFrontend: ${(e as Error).message}`)
            return fail('device-session-error', (e as Error).message, 409)
        }

        return ok({ deviceId, reconnected: true })
    })
}