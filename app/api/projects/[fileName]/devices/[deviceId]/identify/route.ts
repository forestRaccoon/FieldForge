import { NextResponse } from 'next/server'
import { z } from 'zod'
import { ProjectDeviceSchema } from '@core/models'
import { sessionRegistry } from '@/app/api/_lib/sessionRegistry'
import { ok, fail, withErrorHandling } from '@/app/api/_lib/respond'
import { createLogger } from '@core/utils/logger'

const log = createLogger('DeviceIdentify')

// =============================================================================
// СХЕМА
// =============================================================================

const BodySchema = z.object({
    /**
     * Устройство от фронта. Обязательно — идентификация запускается
     * именно для него, даже если оно ещё не сохранено в проекте на диске.
     */
    device: ProjectDeviceSchema,
})

// =============================================================================
// POST — разовая идентификация устройства
// =============================================================================

/**
 * Запускает идентификацию (0x2B + fingerprint) для одного устройства.
 *
 * Не создаёт долгоживущую DeviceSession. Для RTU переиспользует открытый
 * транспорт шины, для TCP — создаёт временное соединение и закрывает.
 *
 * Возвращает результат идентификации — какой профиль подобран (если подобран)
 * и что вернуло устройство на запрос 0x2B.
 */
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
        const input = BodySchema.parse(body)

        // Проверяем, что deviceId из URL совпадает с device.id из тела.
        // Это защита от случайного несовпадения — фронт мог передать
        // устройство из другого контекста.
        if (input.device.id !== deviceId) {
            return fail(
                'bad-request',
                `deviceId в URL (${deviceId}) не совпадает с id в теле (${input.device.id})`,
                400
            )
        }

        try {
            const result = await manager.identifyDeviceOnce(input.device)

            log.info(
                `Идентификация ${deviceId}: method=${result.method}, ` +
                `profileKey=${result.profileKey ?? '—'}`
            )

            return ok({
                method: result.method,
                profileKey: result.profileKey,
                deviceIdData: result.deviceIdData,
            })
        } catch (e) {
            log.warn(`identifyDeviceOnce: ${(e as Error).message}`)
            return fail('device-session-error', (e as Error).message, 409)
        }
    })
}