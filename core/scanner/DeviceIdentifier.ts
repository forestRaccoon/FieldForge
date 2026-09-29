import type { Profile } from '@core/models'
import { profileRegistry } from '@core/profiles'
import { ModbusClient, ModbusExceptionError } from '@core/modbus'
import { decodeValue } from '@core/device'
import { createLogger } from '@core/utils/logger'

const log = createLogger('DeviceIdentifier')

// =============================================================================
// ТИПЫ
// =============================================================================

export type IdentificationMethod = 'deviceId' | 'fingerprint' | 'none'

export interface IdentificationResult {
    /** Метод, которым удалось опознать (или 'none', если не удалось). */
    method: IdentificationMethod
    /** Ключ профиля `code@version`, если опознали. */
    profileKey: string | null
    /** Профиль, если опознали. */
    profile: Profile | null
    /** Сырые данные от FC 0x2B (если устройство ответило). */
    deviceIdData: {
        vendorName?: string
        productName?: string
        productCode?: string
        majorMinorRevision?: string
    } | null
}

// =============================================================================
// ОСНОВНАЯ ФУНКЦИЯ
// =============================================================================

/**
 * Идентификация устройства.
 *
 * Алгоритм:
 *   1. Пробуем FC 0x2B (Read Device Identification).
 *      Если устройство ответило — сопоставляем vendorName + productName
 *      с `identification.deviceId` профилей из каталога.
 *   2. Если 0x2B не поддерживается или не совпало —
 *      пробуем fingerprint: читаем регистры из `identification.fingerprint`
 *      каждого профиля и сверяем с ожидаемыми значениями.
 *   3. Если ничего не подошло — возвращаем method: 'none'.
 *
 * Все ошибки чтения глотаются — если устройство не отвечает, вернём 'none'.
 */
export async function identifyDevice(
    client: ModbusClient,
    byteOrder: { swapBytes: boolean; swapWords: boolean }
): Promise<IdentificationResult> {
    // 1. Пробуем Read Device Identification (FC 0x2B)
    const deviceIdResult = await tryDeviceId(client)
    if (deviceIdResult) {
        const matchedProfile = matchByDeviceId(deviceIdResult)
        if (matchedProfile) {
            log.info(`Устройство опознано через 0x2B: ${matchedProfile.code}@${matchedProfile.version}`)
            return {
                method: 'deviceId',
                profileKey: `${matchedProfile.code}@${matchedProfile.version}`,
                profile: matchedProfile,
                deviceIdData: deviceIdResult,
            }
        }
    }

    // 2. Пробуем fingerprint
    const fpResult = await tryFingerprint(client, byteOrder)
    if (fpResult) {
        log.info(`Устройство опознано через fingerprint: ${fpResult.code}@${fpResult.version}`)
        return {
            method: 'fingerprint',
            profileKey: `${fpResult.code}@${fpResult.version}`,
            profile: fpResult,
            deviceIdData: deviceIdResult,
        }
    }

    // 3. Не опознали
    return {
        method: 'none',
        profileKey: null,
        profile: null,
        deviceIdData: deviceIdResult,
    }
}

// =============================================================================
// 0x2B
// =============================================================================

async function tryDeviceId(
    client: ModbusClient
): Promise<IdentificationResult['deviceIdData'] | null> {
    try {
        const data = await client.readDeviceIdentification()

        // Если устройство ответило, но без ключевых полей — считаем,
        // что 0x2B формально поддерживается, но информативности мало
        if (!data.vendorName && !data.productName) {
            return null
        }

        return {
            vendorName: data.vendorName,
            productName: data.productName,
            productCode: data.productCode,
            majorMinorRevision: data.majorMinorRevision,
        }
    } catch (e) {
        if (e instanceof ModbusExceptionError) {
            // Устройство явно ответило «не поддерживаю» — это нормально
            log.debug('Устройство не поддерживает 0x2B')
        } else {
            // Таймаут или другая ошибка — тоже просто не опознали по этому методу
            log.debug(`0x2B не удалось: ${(e as Error).message}`)
        }
        return null
    }
}

// =============================================================================
// СОПОСТАВЛЕНИЕ ПО 0x2B
// =============================================================================

/**
 * Ищет профиль, у которого `identification.deviceId.vendorName` и
 * `identification.deviceId.productName` совпадают с тем, что вернуло устройство.
 *
 * Оба поля обязаны совпасть. Частичное совпадение не считаем.
 */
function matchByDeviceId(
    data: NonNullable<IdentificationResult['deviceIdData']>
): Profile | null {
    if (!data.vendorName || !data.productName) return null

    const allProfiles = profileRegistry.getAll()

    for (const profile of allProfiles) {
        const id = profile.identification.deviceId
        if (id.vendorName === data.vendorName && id.productName === data.productName) {
            return profile
        }
    }

    log.debug(
        `0x2B вернул vendor="${data.vendorName}", product="${data.productName}", но профиля с таким identification нет`
    )
    return null
}

// =============================================================================
// FINGERPRINT
// =============================================================================

/**
 * Пробует опознать устройство по fingerprint-регистрам.
 *
 * Для каждого профиля с непустым fingerprint:
 *   - читаем все регистры из fingerprint
 *   - сравниваем с ожидаемыми значениями
 *   - если все совпали — профиль найден
 */
async function tryFingerprint(
    client: ModbusClient,
    byteOrder: { swapBytes: boolean; swapWords: boolean }
): Promise<Profile | null> {
    const allProfiles = profileRegistry.getAll()
    const candidates = allProfiles.filter(
        (p) => p.identification.fingerprint && p.identification.fingerprint.length > 0
    )

    if (candidates.length === 0) return null

    // Для каждого профиля-кандидата пробуем прочитать fingerprint
    for (const profile of candidates) {
        const fp = profile.identification.fingerprint!
        const matched = await checkFingerprint(client, fp, byteOrder)
        if (matched) {
            return profile
        }
    }

    return null
}

async function checkFingerprint(
    client: ModbusClient,
    entries: Array<{
        address: number
        type: string
        expected: number | number[]
    }>,
    byteOrder: { swapBytes: boolean; swapWords: boolean }
): Promise<boolean> {
    for (const entry of entries) {
        try {
            const registerCount =
                entry.type === 'int16' || entry.type === 'uint16' ? 1 : 2
            const registers = await client.readHoldingRegisters(
                entry.address,
                registerCount
            )
            const value = decodeValue(
                registers,
                entry.type as 'int16' | 'uint16' | 'int32' | 'uint32' | 'float32',
                byteOrder,
                1
            )

            // Приводим expected к массиву для единообразной проверки
            const expectedValues = Array.isArray(entry.expected)
                ? entry.expected
                : [entry.expected]

            // Совпало, если значение равно хотя бы одному из expected
            const matched = expectedValues.some((exp) => {
                if (entry.type === 'float32') {
                    return compareFloat32Bitwise(exp, value)
                }
                return value === exp
            })

            if (!matched) {
                return false
            }
        } catch {
            return false
        }
    }

    return true
}

function compareFloat32Bitwise(expected: number, actual: number): boolean {
    const buf = new ArrayBuffer(4)
    const view = new DataView(buf)

    view.setFloat32(0, expected)
    const e = view.getUint32(0)

    view.setFloat32(0, actual)
    const a = view.getUint32(0)

    return e === a
}
