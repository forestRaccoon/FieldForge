import {
    describeType,
    getProfileByteOrder,
    type ByteOrder,
    type DeviceAddress,
    type FingerprintEntry,
    type Profile,
} from '@core/models'
import type { WireValue } from '@core/values'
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
import type { ModbusDriver } from './driver'

type FingerprintReader = (entry: FingerprintEntry, byteOrder: ByteOrder) => Promise<WireValue | null>

/** Нет регистра или молчание — это просто несовпадение. Обрыв и отмена пробрасываются. */
function isMismatchError(e: unknown): boolean {
    return isDeviceExceptionError(e) || isProtocolError(e, 'timeout') || isProtocolError(e, 'frame')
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

export function matchModbusDeviceId(identity: DeviceIdentity, profiles: Profile[]): Profile[] {
    const vendor = normalizeId(identity.vendorName)
    const product = normalizeId(identity.productName)
    if (!vendor || !product) return []
    return profiles.filter((p) => {
        const id = p.identification.modbus?.deviceId
        return id !== undefined && normalizeId(id.vendorName) === vendor && normalizeId(id.productName) === product
    })
}

/**
 * Оценка профилей по отпечатку. Обязательные записи читаются первыми:
 * первое же несовпадение отвергает профиль, и слабые записи для него не читаются.
 */
async function scoreProfiles(profiles: Profile[], read: FingerprintReader): Promise<ScoredProfile[]> {
    const out: ScoredProfile[] = []
    for (const profile of profiles) {
        const entries = profile.identification.modbus?.fingerprint
        if (!entries) continue
        const byteOrder = getProfileByteOrder(profile)
        const ordered = [...entries.filter((e) => !e.optional), ...entries.filter((e) => e.optional)]

        const results: EntryResult[] = []
        let rejected = false
        for (const entry of ordered) {
            const value = await read(entry, byteOrder)
            const float32 = entry.type.kind === 'float' && entry.type.size === 4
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

function fromScores(
    method: 'identity' | 'fingerprint',
    identity: DeviceIdentity | null,
    ranked: ScoredProfile[]
): IdentificationResult {
    return {
        method,
        identity,
        candidates: ranked.map((r) => `${r.profile.code}@${r.profile.version}`),
        scores: toScoreMap(ranked),
    }
}

/**
 * 1. FC 0x2B → профили по vendorName + productName.
 *    Подошли разные модели — уточняем и сортируем по отпечатку.
 * 2. 0x2B не поддерживается или профиль не найден — отпечаток по всем профилям протокола.
 */
export async function identifyModbusDevice(
    driver: ModbusDriver,
    address: DeviceAddress,
    catalog: Profile[],
    options: RequestOptions
): Promise<IdentificationResult> {
    const profiles = catalog.filter((p) => p.protocols.includes(driver.kind))

    return driver.hold(address, async () => {
        let identity: DeviceIdentity | null = null
        try {
            identity = await driver.readIdentity(address, options)
        } catch (e) {
            // Часть устройств закрывает соединение на неподдерживаемую 0x2B.
            // Соединение восстановится на первом запросе отпечатка — опознание продолжаем.
            if (!isProtocolError(e, 'link')) throw e
        }
        const read = createReader(driver, address, options)

        if (identity) {
            const byId = matchModbusDeviceId(identity, profiles)
            if (byId.length > 0) {
                if (new Set(byId.map((p) => p.code)).size > 1) {
                    const ranked = await scoreProfiles(byId, read)
                    if (ranked.length > 0) return fromScores('identity', identity, ranked)
                }
                return { method: 'identity', identity, candidates: toCandidateKeys(byId) }
            }
        }

        const ranked = await scoreProfiles(profiles, read)
        return ranked.length > 0
            ? fromScores('fingerprint', identity, ranked)
            : { method: null, identity, candidates: [] }
    })
}