import { NextResponse } from 'next/server'
import { z } from 'zod'
import { ProjectDeviceSchema } from '@core/models'
import { sessionRegistry } from '@/app/api/_lib/sessionRegistry'
import { ok, fail, withErrorHandling } from '@/app/api/_lib/respond'
import { createLogger } from '@core/utils/logger'

const log = createLogger('DeviceRead')

const ReadBodySchema = z.object({
    device: ProjectDeviceSchema.optional(),
    keys: z.array(z.string()).optional(),
    section: z.enum(['configuration', 'monitoring', 'communication']).optional(),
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
            return fail(
                'session-not-open',
                `Сессия проекта не открыта: ${decoded}`,
                409
            )
        }

        let body: unknown = {}
        try {
            body = await request.json()
        } catch {
            // пустое тело
        }
        const input = ReadBodySchema.parse(body)

        // Если фронт прислал устройство — гарантируем сессию.
        // Метод сам решит: создать, ничего не делать или пересоздать
        // (если адрес устройства изменился).
        if (input.device) {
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

        let result
        if (input.keys) {
            result = await session.readParameters(input.keys)
        } else if (input.section) {
            result = await session.readSection(input.section)
        } else {
            result = await session.readAll()
        }

        return ok({
            deviceId,
            values: result.values,
            errors: result.errors,
            readAt: new Date().toISOString(),
        })
    })
}