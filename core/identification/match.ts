import { compareSemver, getProfileKey, parseProfileKey, type FingerprintExpected, type Profile } from '@core/models'

/** Без \0, пробелов по краям и двойных пробелов, без учёта регистра. */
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

/** Числовое сравнение с учётом float32: оба значения округляются до одинарной точности. */
export function numbersMatch(expected: number, actual: number, float32: boolean): boolean {
    if (float32) return Math.fround(actual) === Math.fround(expected)
    return actual === expected
}

/** Совпадает ли значение с устройства с ожидаемым (одно значение или список). Строки — без учёта регистра. */
export function matchesExpected(expected: FingerprintExpected, actual: unknown, float32 = false): boolean {
    const list: Array<number | string> = Array.isArray(expected) ? expected : [expected]
    if (typeof actual === 'string') {
        const a = normalizeId(actual)
        return list.some((e) => typeof e === 'string' && normalizeId(e) === a)
    }
    if (typeof actual === 'number') {
        return list.some((e) => typeof e === 'number' && numbersMatch(e, actual, float32))
    }
    return false
}

// =============================================================================
// ОЦЕНКА ОТПЕЧАТКА
// =============================================================================

export interface FingerprintScore {
    /** Сколько записей совпало. */
    matched: number
    /** Сколько записей в отпечатке. */
    total: number
}

export interface EntryResult {
    matched: boolean
    optional: boolean
}

/** null — профиль отвергнут: не совпала обязательная запись. */
export function scoreFingerprint(results: EntryResult[]): FingerprintScore | null {
    let matched = 0
    for (const r of results) {
        if (r.matched) matched++
        else if (!r.optional) return null
    }
    return { matched, total: results.length }
}

export interface ScoredProfile {
    profile: Profile
    score: FingerprintScore
}

/** Больше совпадений — выше; при равенстве — большая доля совпадений; затем по code и от новой версии к старой. */
export function rankByScore(items: ScoredProfile[]): ScoredProfile[] {
    return [...items].sort(
        (a, b) =>
            b.score.matched - a.score.matched ||
            b.score.matched / b.score.total - a.score.matched / a.score.total ||
            a.profile.code.localeCompare(b.profile.code) ||
            compareSemver(b.profile.version, a.profile.version)
    )
}

export function toScoreMap(items: ScoredProfile[]): Record<string, FingerprintScore> {
    return Object.fromEntries(items.map((i) => [getProfileKey(i.profile), i.score]))
}

// =============================================================================
// АВТОНАЗНАЧЕНИЕ
// =============================================================================

/**
 * Профиль назначается сам, если:
 *   - все кандидаты — версии одной модели (берётся лучшая), или
 *   - у лучшего кандидата совпало строго больше записей, чем у любой другой модели.
 * Иначе выбор за пользователем.
 */
export function pickAutoAssign(
    candidateKeys: string[],
    scores?: Record<string, FingerprintScore>
): string | null {
    if (candidateKeys.length === 0) return null
    const best = candidateKeys[0]
    const bestCode = parseProfileKey(best)?.code
    const codes = new Set(candidateKeys.map((k) => parseProfileKey(k)?.code))
    if (codes.size === 1) return best

    const bestScore = scores?.[best]
    if (!bestScore) return null
    for (const key of candidateKeys) {
        if (parseProfileKey(key)?.code === bestCode) continue
        const other = scores?.[key]
        if (!other || other.matched >= bestScore.matched) return null
    }
    return best
}