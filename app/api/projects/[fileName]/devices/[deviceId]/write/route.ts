import { NextResponse } from 'next/server'
import { z } from 'zod'
import { ProjectDeviceSchema } from '@core/models'
import { sessionRegistry } from '@/app/api/_lib/sessionRegistry'
import { ok, fail, withErrorHandling } from '@/app/api/_lib/respond'
import { createLogger } from '@core/utils/logger'

const log = createLogger('DeviceWrite')

// =============================================================================
// СХЕМА
// =============================================================================

const WriteBodySchema = z.object({
    device: ProjectDeviceSchema.optional(),
    values: z.record(z.string(), z.number()),
})

// =============================================================================
// POST
// =============================================================================

export async function POST(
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

        const body = await request.json()
        const input = WriteBodySchema.parse(body)

        if (input.device && !manager.getDeviceState(deviceId)) {
            try {
                await manager.ensureDeviceSessionFromFrontend(input.device)
            } catch (e) {
                log.warn(`ensureDeviceSessionFromFrontend: ${(e as Error).message}`)
                return fail('device-session-error', (e as Error).message, 409)
            }
        }

        let session
        try {
            session = await manager.getDeviceSession(deviceId)
        } catch (e) {
            log.warn(`getDeviceSession: ${(e as Error).message}`)
            return fail('device-session-error', (e as Error).message, 409)
        }

        const result = await session.writeParameters(input.values)

        return ok({
            deviceId,
            written: result.written,
            errors: result.errors,
            writtenAt: new Date().toISOString(),
        })
    })
}