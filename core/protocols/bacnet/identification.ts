import type { BacnetAddress, BacnetFingerprintEntry, BacnetIpAddress, Profile } from '@core/models'
import {
    matchesExpected,
    normalizeId,
    rankByScore,
    scoreFingerprint,
    toCandidateKeys,
    toScoreMap,
    type EntryResult,
    type ScoredProfile,
} from '@core/identification'
import { isDeviceExceptionError, isProtocolError } from '../errors'
import type { DeviceIdentity, IdentificationResult, RequestOptions } from '../types'
import type { BacnetDriver } from './driver'
import { DecodeError, toWireValue, type BacnetValue } from './encoding'

type Reader = (address: BacnetAddress) => Promise<number | string | null>

/** Нет свойства или объекта — просто несовпадение. Обрыв и отмена пробрасываются. */
function isMismatchError(e: unknown): boolean {
    return (
        e instanceof DecodeError ||
        isDeviceExceptionError(e) ||
        isProtocolError(e, 'timeout') ||
        isProtocolError(e, 'frame') ||
        isProtocolError(e, 'unsupported')
    )
}

/** Одно чтение на свойство за одну идентификацию. */
function createReader(driver: BacnetDriver, device: BacnetIpAddress, options: RequestOptions): Reader {
    const cache = new Map<string, Promise<number | string | null>>()
    return (address) => {
        const key = `${address.objectType}:${address.instance ?? 'dev'}:${address.property}`
        let pending = cache.get(key)
        if (!pending) {
            pending = driver
                .readAddress(device, address, options)
                .then((v) => toWireValue(v, key) as number | string)
                .catch((e: unknown) => {
                    if (isMismatchError(e)) return null
                    throw e
                })
            cache.set(key, pending)
        }
        return pending
    }
}

function text(value: number | string | null): string | undefined {
    return typeof value === 'string' && value ? value : undefined
}

/** Профили, у которых объект device совпал: vendorId, modelName и (если задано) начало firmwareRevision. */
function matchDeviceObject(identity: DeviceIdentity, profiles: Profile[]): Profile[] {
    const model = normalizeId(identity.modelName)
    const firmware = normalizeId(identity.revision)
    if (identity.vendorId === undefined || !model) return []
    return profiles.filter((p) => {
        const d = p.identification.bacnet?.deviceObject
        return (
            d !== undefined &&
            d.vendorId === identity.vendorId &&
            normalizeId(d.modelName) === model &&
            (!d.firmwareRevision || firmware.startsWith(normalizeId(d.firmwareRevision)))
        )
    })
}

/** Обязательные записи отпечатка — первыми: первое несовпадение отвергает профиль. */
async function scoreProfiles(profiles: Profile[], read: Reader): Promise<ScoredProfile[]> {
    const out: ScoredProfile[] = []
    for (const profile of profiles) {
        const entries: BacnetFingerprintEntry[] | undefined = profile.identification.bacnet?.fingerprint
        if (!entries) continue
        const ordered = [...entries.filter((e) => !e.optional), ...entries.filter((e) => e.optional)]
        const results: EntryResult[] = []
        let rejected = false
        for (const entry of ordered) {
            const value = await read(entry.address)
            // analog presentValue — REAL (float32) на проводе
            const float32 = entry.address.property === 'presentValue' && entry.address.objectType.startsWith('analog')
            const matched = value !== null && matchesExpected(entry.expected, value, float32)
            if (!matched && !entry.optional) {
                rejected = true
                break
            }
            results.push({ matched, optional: entry.optional })
        }
        if (rejected) continue
        const score = scoreFingerprint(results)
        if (score) out.push({ profile, score })
    }
    return rankByScore(out)
}

/**
 * 1. Объект device: vendorIdentifier + modelName (+ firmwareRevision) → профили.
 *    Подошли разные модели — уточняем отпечатком.
 * 2. Не подошёл ни один — отпечаток по всем профилям BACnet/IP.
 */
export async function identifyBacnetDevice(
    driver: BacnetDriver,
    address: BacnetIpAddress,
    catalog: Profile[],
    options: RequestOptions
): Promise<IdentificationResult> {
    const profiles = catalog.filter((p) => p.protocols.includes('bacnet-ip'))
    const read = createReader(driver, address, options)
    const prop = (property: BacnetAddress['property']) => read({ objectType: 'device', property })

    // vendorIdentifier — не строковое свойство профиля, читается напрямую
    let vendorId: number | undefined
    try {
        const v: BacnetValue = await driver.readProperty(address, 8, address.deviceInstance, 120, options)
        if (v.tag === 'number') vendorId = v.value
    } catch (e) {
        // Молчит на первом же запросе — остальные свойства тоже не ответят: не ждём их таймауты
        if (!isMismatchError(e) || isProtocolError(e, 'timeout')) throw e
    }
    const [modelName, vendorName, firmware, objectName] = await Promise.all([
        prop('modelName'),
        prop('vendorName'),
        prop('firmwareRevision'),
        prop('objectName'),
    ])

    const identity: DeviceIdentity = {
        family: 'bacnet',
        vendorId,
        vendorName: text(vendorName),
        modelName: text(modelName),
        productName: text(objectName),
        revision: text(firmware),
        raw: Object.fromEntries(
            Object.entries({ vendorId, modelName, vendorName, firmware, objectName }).filter(
                (e): e is [string, string | number] => e[1] !== null && e[1] !== undefined
            )
        ),
    }

    const byDevice = matchDeviceObject(identity, profiles)
    if (byDevice.length > 0) {
        if (new Set(byDevice.map((p) => p.code)).size > 1) {
            const ranked = await scoreProfiles(byDevice, read)
            if (ranked.length > 0) {
                return { method: 'identity', identity, candidates: ranked.map((r) => `${r.profile.code}@${r.profile.version}`), scores: toScoreMap(ranked) }
            }
        }
        return { method: 'identity', identity, candidates: toCandidateKeys(byDevice) }
    }

    const ranked = await scoreProfiles(profiles, read)
    return ranked.length > 0
        ? {
            method: 'fingerprint',
            identity,
            candidates: ranked.map((r) => `${r.profile.code}@${r.profile.version}`),
            scores: toScoreMap(ranked),
        }
        : { method: null, identity, candidates: [] }
}
