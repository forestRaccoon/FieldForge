import {
    describeType,
    getProfileByteOrder,
    type ByteOrder,
    type DeviceAddress,
    type FingerprintEntry,
    type Profile,
} from '@core/models'
import type { WireValue } from '@core/values'
import { normalizeId, numbersMatch, toCandidateKeys } from '@core/identification'
import { DeviceExceptionError, isProtocolError } from '../errors'
import type { DeviceIdentity, IdentificationResult, RequestOptions } from '../types'
import type { ModbusDriver } from './driver'

type FingerprintReader = (entry: FingerprintEntry, byteOrder: ByteOrder) => Promise<WireValue | null>

/** Нет регистра или молчание — это просто несовпадение. Обрыв и отмена пробрасываются. */
function isMismatchError(e: unknown): boolean {
    return e instanceof DeviceExceptionError || isProtocolError(e, 'timeout') || isProtocolError(e, 'frame')
}

/** Одно чтение на адрес/тип/порядок байт за одну идентификацию. */
function createReader(driver: ModbusDriver, address: DeviceAddress, options: RequestOptions): FingerprintReader {
    const cache = new Map<string, Promise<WireValue | null>>()
    return (entry, byteOrder) => {
        const key =
            `${entry.address.area}:${entry.address.register}:${describeType(entry.type)}:` +
            `${Number(byteOrder.swapBytes)}${Number(byteOrder.swapWords)}`
        let pending = cache.get(key)
        if (!pending) {
            pending = driver.readTyped(address, entry.address, entry.type, byteOrder, options).catch((e: unknown) => {
                if (isMismatchError(e)) return null
                throw e
            })
            cache.set(key, pending)
        }
        return pending
    }
}

function fingerprintMatches(entry: FingerprintEntry, actual: WireValue): boolean {
    if (typeof actual !== 'number') return false
    const expected = Array.isArray(entry.expected) ? entry.expected : [entry.expected]
    const float32 = entry.type.kind === 'float' && entry.type.size === 4
    return expected.some((e) => numbersMatch(e, actual, float32))
}

export function matchModbusDeviceId(identity: DeviceIdentity, profiles: Profile[]): Profile[] {
    const vendor = normalizeId(identity.vendorName)
    const product = normalizeId(identity.productName)
    if (!vendor || !product) return []
    return profiles.filter((p) => {
        const id = p.identification.modbus?.deviceId
        return id !== undefined && normalizeId(id.vendorName) === vendor && normalizeId(id.productName) === product
    })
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
 *    Если подошли разные модели — уточняем по fingerprint.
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