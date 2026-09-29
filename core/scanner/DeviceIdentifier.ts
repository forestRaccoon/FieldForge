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
    method: IdentificationMethod
    profileKey: string | null
    profile: Profile | null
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

export async function identifyDevice(
    client: ModbusClient,
    byteOrder: { swapBytes: boolean; swapWords: boolean }
): Promise<IdentificationResult> {
    // ===========================================================================
    // ШАГ 1: FC 0x2B
    // ===========================================================================

    const deviceIdResult = await tryDeviceId(client)

    if (deviceIdResult) {
        // 1a. Полное совпадение по vendorName + productName
        const matchedProfile = matchByDeviceId(deviceIdResult)
        if (matchedProfile) {
            log.info(
                `Устройство опознано через 0x2B: ${matchedProfile.code}@${matchedProfile.version}`
            )
            return {
                method: 'deviceId',
                profileKey: `${matchedProfile.code}@${matchedProfile.version}`,
                profile: matchedProfile,
                deviceIdData: deviceIdResult,
            }
        }

        // 1b. Полного совпадения нет, но есть vendorName — соберём вендорские
        //     профили, чтобы проверить их fingerprint'ы в первую очередь.
        const vendorCandidates = deviceIdResult.vendorName
            ? findProfilesByVendor(deviceIdResult.vendorName)
            : []

        if (vendorCandidates.length > 0) {
            log.debug(
                `0x2B вернул vendor="${deviceIdResult.vendorName}", профиль не найден. ` +
                `Приоритетный fingerprint среди ${vendorCandidates.length} профилей вендора`
            )
        }

        const fpResult = await tryFingerprint(client, byteOrder, vendorCandidates)
        if (fpResult) {
            log.info(
                `Устройство опознано через fingerprint: ${fpResult.code}@${fpResult.version}`
            )
            return {
                method: 'fingerprint',
                profileKey: `${fpResult.code}@${fpResult.version}`,
                profile: fpResult,
                deviceIdData: deviceIdResult,
            }
        }

        // Не опознали, но 0x2B что-то вернул
        return {
            method: 'none',
            profileKey: null,
            profile: null,
            deviceIdData: deviceIdResult,
        }
    }

    // ===========================================================================
    // ШАГ 2: fingerprint по всем профилям (0x2B не сработал)
    // ===========================================================================

    const fpResult = await tryFingerprint(client, byteOrder, [])
    if (fpResult) {
        log.info(
            `Устройство опознано через fingerprint: ${fpResult.code}@${fpResult.version}`
        )
        return {
            method: 'fingerprint',
            profileKey: `${fpResult.code}@${fpResult.version}`,
            profile: fpResult,
            deviceIdData: null,
        }
    }

    // ===========================================================================
    // ШАГ 3: ничего не подошло
    // ===========================================================================

    return {
        method: 'none',
        profileKey: null,
        profile: null,
        deviceIdData: null,
    }
}

// =============================================================================
// КАСКАД 1: 0x2B
// =============================================================================

async function tryDeviceId(
    client: ModbusClient
): Promise<IdentificationResult['deviceIdData'] | null> {
    try {
        const data = await client.readDeviceIdentification()
        if (!data.vendorName && !data.productName) return null

        return {
            vendorName: data.vendorName,
            productName: data.productName,
            productCode: data.productCode,
            majorMinorRevision: data.majorMinorRevision,
        }
    } catch (e) {
        if (e instanceof ModbusExceptionError) {
            log.debug('Устройство не поддерживает 0x2B')
        } else {
            log.debug(`0x2B не удалось: ${(e as Error).message}`)
        }
        return null
    }
}

// =============================================================================
// ПОИСК ПРОФИЛЯ ПО 0x2B
// =============================================================================

function matchByDeviceId(
    data: NonNullable<IdentificationResult['deviceIdData']>
): Profile | null {
    if (!data.vendorName || !data.productName) return null

    const allProfiles = profileRegistry.getAll()

    for (const profile of allProfiles) {
        const id = profile.identification.deviceId
        if (
            id.vendorName === data.vendorName &&
            id.productName === data.productName
        ) {
            return profile
        }
    }

    log.debug(
        `0x2B вернул vendor="${data.vendorName}", product="${data.productName}", ` +
        `но профиля с таким identification нет`
    )
    return null
}

/**
 * Возвращает профили, у которых `identification.deviceId.vendorName`
 * совпадает с указанным (регистронезависимо, trim).
 */
function findProfilesByVendor(vendorName: string): Profile[] {
    const target = vendorName.trim().toLowerCase()
    const allProfiles = profileRegistry.getAll()

    return allProfiles.filter(
        (p) =>
            p.identification.deviceId.vendorName.trim().toLowerCase() === target
    )
}

// =============================================================================
// КАСКАД 2: FINGERPRINT
// =============================================================================

/**
 * Пробует опознать устройство по fingerprint-регистрам.
 *
 * @param priorityCandidates — профили, которые проверяются первыми
 *   (например, все профили конкретного вендора, если 0x2B вернул его имя).
 *   После них — все остальные профили каталога, исключая уже проверенные.
 */
async function tryFingerprint(
    client: ModbusClient,
    byteOrder: { swapBytes: boolean; swapWords: boolean },
    priorityCandidates: Profile[]
): Promise<Profile | null> {
    const allProfiles = profileRegistry.getAll()

    const withFingerprint = (p: Profile) =>
        p.identification.fingerprint && p.identification.fingerprint.length > 0

    // Формируем очередь: сначала приоритетные, потом остальные
    const priorityKeys = new Set(
        priorityCandidates.map((p) => `${p.code}@${p.version}`)
    )

    const priorityList = priorityCandidates.filter(withFingerprint)
    const restList = allProfiles.filter(
        (p) => withFingerprint(p) && !priorityKeys.has(`${p.code}@${p.version}`)
    )

    const queue = [...priorityList, ...restList]

    if (queue.length === 0) return null

    for (const profile of queue) {
        const fp = profile.identification.fingerprint!
        const matched = await checkFingerprint(client, fp, byteOrder)
        if (matched) return profile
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

            const expectedValues = Array.isArray(entry.expected)
                ? entry.expected
                : [entry.expected]

            const matched = expectedValues.some((exp) => {
                if (entry.type === 'float32') {
                    return compareFloat32Bitwise(exp, value)
                }
                return value === exp
            })

            if (!matched) return false
        } catch {
            return false
        }
    }

    return true
}

// =============================================================================
// УТИЛИТЫ СРАВНЕНИЯ
// =============================================================================

/**
 * Побитовое сравнение двух float32-значений.
 *
 * Обычное сравнение через === не подходит для fingerprint: производитель
 * записал в регистр конкретное битовое представление, и даже «одинаковые»
 * математически значения могут отличаться в младших битах.
 */
function compareFloat32Bitwise(expected: number, actual: number): boolean {
    const buf = new ArrayBuffer(4)
    const view = new DataView(buf)

    view.setFloat32(0, expected)
    const e = view.getUint32(0)

    view.setFloat32(0, actual)
    const a = view.getUint32(0)

    return e === a
}