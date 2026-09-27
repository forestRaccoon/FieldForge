import { NextResponse } from 'next/server'
import { z } from 'zod'
import { sessionRegistry } from '@/app/api/_lib/sessionRegistry'
import { ok, fail, withErrorHandling } from '@/app/api/_lib/respond'

// =============================================================================
// СХЕМА
// =============================================================================

const WriteBodySchema = z.object({
    /**
     * Значения для записи: ключ параметра → человекочитаемое значение.
     */
    values: z.record(z.string(), z.number()),
})

// =============================================================================
// POST — запись параметров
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

        const session = manager.getDeviceSession(deviceId)
        const result = await session.writeParameters(input.values)

        return ok({
            deviceId,
            written: result.written,
            errors: result.errors,
            writtenAt: new Date().toISOString(),
        })
    })
}