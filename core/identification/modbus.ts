import { describeType, getProfileByteOrder, type ByteOrder, type DeviceAddress, type FingerprintEntry, type Profile } from '@core/models'
import { DeviceExceptionError, isProtocolError, type DeviceIdentity, type RequestOptions } from '@core/protocols'
import type { ModbusDriver } from '@core/protocols/modbus'
import type { WireValue } from '@core/values'
import { fingerprintMatches, matchModbusDeviceId, toCandidateKeys } from './match'

export interface IdentificationResult {
    method: 'identity' | 'fingerprint' | null
    identity: DeviceIdentity | null
    /** Ключи подходящих профилей, лучший первым. */
    candidates: string[]
}

type FingerprintReader = (entry: FingerprintEntry, byteOrder: ByteOrder) => Promise<WireValue | null>

/** Одно чтение на адрес/тип/порядок байт за идентификацию. */
function createReader(driver: ModbusDriver, address: DeviceAddress, options: RequestOptions): FingerprintReader {
    const cache = new Map<string, Promise<WireValue | null>>()
    return (entry, byteOrder) => {
        const key = `${entry.address.area}:${entry.address.register}:${describeType(entry.type)}:${+byteOrder.swapBytes}${+byteOrder.swapWords}`
        let pending = cache.get(key)
        if (!pending) {
            pending = driver.readTyped(address, entry.address, entry.type, byteOrder, options).catch((e: unknown) => {
                // «Нет такого регистра» и молчание — просто несовпадение; обрыв и отмена — пробрасываем
                if (e instanceof DeviceExceptionError || isProtocolError(e, 'timeout') || isProtocolError(e, 'frame')) {
                    return null
                }
                throw e
            })
            cache.set(key, pending)
        }
        return pending
    }
}

async function filterByFingerprint(profiles: Profile[], read: FingerprintReader): Promise<Profile[]> {
    const matched: Profile[] = []
    for (const profile of profiles) {
        const entries = profile.identification.modbus?.fingerprint
        if (!entries) continue
        const byteOrder = getProfileByteOrder(profile)
        let ok = true
        for (const entry of entries) {
            const value = await read(entry, byteOrder)
            if (value === null || !fingerprintMatches(entry, value)) {
                ok = false
                break
            }
        }
        if (ok) matched.push(profile)
    }
    return matched
}

/**
 * 1. FC 0x2B → профили по vendorName + productName.
 *    Если подошло несколько разных моделей — уточняем по fingerprint.
 * 2. Иначе — fingerprint по всем профилям, поддерживающим протокол окружения.
 */
export async function identifyModbusDevice(
    driver: ModbusDriver,
    address: DeviceAddress,
    catalog: Profile[],
    options: RequestOptions
): Promise<IdentificationResult> {
    const profiles = catalog.filter((p) => p.protocols.includes(driver.kind))

    return driver.hold(address, async () => {
        const identity = await driver.readIdentity(address, options)
        const read = createReader(driver, address, options)

        if (identity) {
            const byId = matchModbusDeviceId(identity, profiles)
            if (byId.length > 0) {
                let candidates = byId
                if (new Set(byId.map((p) => p.code)).size > 1) {
                    const narrowed = await filterByFingerprint(byId, read)
                    if (narrowed.length > 0) candidates = narrowed
                }
                return { method: 'identity', identity, candidates: toCandidateKeys(candidates) }
            }
        }

        const matched = await filterByFingerprint(profiles, read)
        return matched.length > 0
            ? { method: 'fingerprint', identity, candidates: toCandidateKeys(matched) }
            : { method: null, identity, candidates: [] }
    })
}