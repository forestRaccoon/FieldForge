import { compareSemver, getProfileKey, parseProfileKey, type Profile } from '@core/models'

/** Без \0, пробелов по краям и двойных пробелов, без учётарегистра. */
export function normalizeId(value: string | undefined): string {
    return (value ?? '').replace(/\u0000/g, '').trim().replace(/\s+/g, ' ').toLowerCase()
}

/** По code, внутри — от новой версии к старой. */
export function sortProfilesByPreference(profiles: Profile[]): Profile[] {
    return [...profiles].sort((a, b) => a.code.localeCompare(b.code) || compareSemver(b.version, a.version))
}

export function toCandidateKeys(profiles: Profile[]): string[] {
    return sortProfilesByPreference(profiles).map(getProfileKey)
}

/**
 * Назначать автоматически, только если все кандидаты — версии одной модели.
 * Кандидаты уже отсортированы, поэтому лучший — первый.
 */
export function pickAutoAssign(candidateKeys: string[]): string | null {
    if (candidateKeys.length === 0) return null
    const codes = new Set(candidateKeys.map((k) => parseProfileKey(k)?.code))
    return codes.size === 1 ? candidateKeys[0] : null
}

/** Числовое сравнение с учётом float32: значения сравниваются побитово после округления до одинарной точности. */
export function numbersMatch(expected: number, actual: number, float32: boolean): boolean {
    if (float32) return Math.fround(actual) === Math.fround(expected)
    return actual === expected
}