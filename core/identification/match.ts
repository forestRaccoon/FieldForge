import { compareSemver, getProfileKey, parseProfileKey, type FingerprintEntry, type Profile } from '@core/models'
import type { DeviceIdentity } from '@core/protocols'
import type { WireValue } from '@core/values'

/** Без \0, пробелов по краям и двойных пробелов, без учёта регистра. */
export function normalizeId(value: string | undefined): string {
    return (value ?? '').replace(/\u0000/g, '').trim().replace(/\s+/g, ' ').toLowerCase()
}

/** По code, внутри — от новой версии к старой. */
export function sortProfilesByPreference(profiles: Profile[]): Profile[] {
    return [...profiles].sort((a, b) => a.code.localeCompare(b.code) || compareSemver(b.version, a.version))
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

export function fingerprintMatches(entry: FingerprintEntry, actual: WireValue): boolean {
    if (typeof actual !== 'number') return false
    const expected = Array.isArray(entry.expected) ? entry.expected : [entry.expected]
    if (entry.type.kind === 'float' && entry.type.size === 4) {
        const a = Math.fround(actual)
        return expected.some((e) => Math.fround(e) === a)
    }
    return expected.includes(actual)
}

/**
 * Назначать автоматически, только если все кандидаты — версии одной модели.
 * Тогда берётся самая новая (кандидаты уже отсортированы).
 */
export function pickAutoAssign(candidateKeys: string[]): string | null {
    if (candidateKeys.length === 0) return null
    const codes = new Set(candidateKeys.map((k) => parseProfileKey(k)?.code))
    return codes.size === 1 ? candidateKeys[0] : null
}

export function toCandidateKeys(profiles: Profile[]): string[] {
    return sortProfilesByPreference(profiles).map(getProfileKey)
}