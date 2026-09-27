import { NextResponse } from 'next/server'
import { z } from 'zod'
import { sessionRegistry } from '@/app/api/_lib/sessionRegistry'
import { ok, fail, withErrorHandling } from '@/app/api/_lib/respond'

// =============================================================================
// СХЕМА ВХОДНЫХ ДАННЫХ
// =============================================================================

const ReadBodySchema = z.object({
    /**
     * Ключи параметров для чтения.
     * Если не заданы — читается всё (все секции).
     * Если задан `section` — читается вся секция.
     */
    keys: z.array(z.string()).optional(),
    section: z.enum(['configuration', 'monitoring', 'communication']).optional(),
})

// =============================================================================
// POST — чтение параметров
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

        let body: unknown = {}
        try {
            body = await request.json()
        } catch {
            // Пустое тело — читаем всё
        }

        const input = ReadBodySchema.parse(body)

        const session = manager.getDeviceSession(deviceId)

        // Определяем, что читать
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