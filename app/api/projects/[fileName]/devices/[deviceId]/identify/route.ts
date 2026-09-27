import { NextResponse } from 'next/server'
import { z } from 'zod'
import { sessionRegistry } from '@/app/api/_lib/sessionRegistry'
import { profileRegistry } from '@core/profiles'
import { ok, fail, errors, withErrorHandling } from '@/app/api/_lib/respond'

// =============================================================================
// СХЕМА
// =============================================================================

const AssignProfileBodySchema = z.object({
    /** Ключ профиля `code@version` для назначения Unknown-устройству. */
    profileKey: z.string().min(1),
    /**
     * Порядок байт для устройства.
     * Если не задан — берётся из defaults профиля.
     */
    byteOrder: z
        .object({
            swapBytes: z.boolean(),
            swapWords: z.boolean(),
        })
        .optional(),
})

// =============================================================================
// POST — назначить профиль Unknown-устройству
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
        const input = AssignProfileBodySchema.parse(body)

        // Проверяем, что профиль существует
        const profile = await profileRegistry.getByKey(input.profileKey)
        if (!profile) {
            return errors.notFound(`Профиль не найден: ${input.profileKey}`)
        }

        // Проверяем, что устройство существует в проекте
        const project = manager.getProject()
        if (!project) {
            return fail('session-not-open', 'Проект не открыт', 409)
        }

        const device = project.devices.find((d) => d.id === deviceId)
        if (!device) {
            return errors.notFound(`Устройство не найдено: ${deviceId}`)
        }

        // Устройство должно быть Unknown, чтобы его можно было «назначить»
        if (device.status !== 'unknown') {
            return errors.conflict(
                `Устройство "${device.name}" уже опознано (${device.profileRef})`
            )
        }

        // Возвращаем данные для обновления проекта на фронте.
        // Фактическое изменение проекта и пересохранение — задача фронта,
        // который вызовет PUT /save с обновлённым проектом.
        return ok({
            deviceId,
            profileKey: input.profileKey,
            profile: {
                code: profile.code,
                version: profile.version,
                vendor: profile.vendor,
                model: profile.model,
                type: profile.type,
            },
            byteOrder: input.byteOrder ?? profile.defaults.byteOrder,
        })
    })
}