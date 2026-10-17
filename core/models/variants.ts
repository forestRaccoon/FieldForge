import { SECTION_NAMES, type Profile, type ProfileParameter, type VariantCondition } from './profile.schema'

// =============================================================================
// ВАРИАНТЫ ЧИСЛОВЫХ ПАРАМЕТРОВ: масштаб, единица и пределы по значениям других параметров
// =============================================================================
//
// Значения параметров-источников (типоразмер, шаг рампы, единицы процесса) приходят от вызывающего:
// рантайм берёт прочитанные с устройства, интерфейс — те же значения из своего состояния.

/** Как применён вариант: matched — индекс сработавшего варианта; missing — источники без значения. */
export interface VariantResolution {
    matched: number | null
    missing: string[]
    /** Значения источников, по которым выбран вариант (для подсказки в интерфейсе). */
    sources: Record<string, number>
}

const resolutions = new WeakMap<ProfileParameter, VariantResolution>()

/** Сведения о выборе варианта; null — у параметра нет вариантов. */
export function getVariantResolution(p: ProfileParameter): VariantResolution | null {
    return resolutions.get(p) ?? null
}

export function matchesCondition(value: number, condition: VariantCondition): boolean {
    if (Array.isArray(condition)) return condition.includes(value)
    return (condition.min === undefined || value >= condition.min) && (condition.max === undefined || value <= condition.max)
}

/** Ключи параметров, от которых зависят варианты переданных параметров. */
export function getVariantSourceKeys(parameters: Iterable<ProfileParameter>): string[] {
    const keys = new Set<string>()
    for (const p of parameters) {
        if (p.valueType !== 'numeric' || !p.variants) continue
        for (const v of p.variants) for (const key of Object.keys(v.when)) keys.add(key)
    }
    return [...keys]
}

/**
 * Параметр с полями сработавшего варианта. Пока значение источника неизвестно — поля самого параметра
 * (запасной вариант), resolution.missing его называет. Без вариантов возвращается тот же объект.
 */
export function resolveParameter(p: ProfileParameter, valueOf: (key: string) => number | undefined): ProfileParameter {
    if (p.valueType !== 'numeric' || !p.variants) return p

    const sources: Record<string, number> = {}
    const missing = new Set<string>()
    let matched: number | null = null
    for (let i = 0; i < p.variants.length && matched === null; i++) {
        let ok = true
        for (const [key, condition] of Object.entries(p.variants[i].when)) {
            const value = valueOf(key)
            if (value === undefined) {
                missing.add(key)
                ok = false
            } else {
                sources[key] = value
                if (!matchesCondition(value, condition)) ok = false
            }
        }
        if (ok) matched = i
    }

    let resolved: ProfileParameter = { ...p }
    if (matched !== null) {
        const { when: _when, ...overrides } = p.variants[matched]
        resolved = { ...p, ...overrides }
    }
    resolutions.set(resolved, { matched, missing: matched === null ? [...missing] : [], sources })
    return resolved
}

/** Профиль с разрешёнными вариантами; без вариантов — тот же объект. */
export function resolveProfile(profile: Profile, valueOf: (key: string) => number | undefined): Profile {
    let changed = false
    const next = { ...profile }
    for (const s of SECTION_NAMES) {
        const parameters = profile[s].parameters.map((p) => resolveParameter(p, valueOf))
        if (parameters.some((p, i) => p !== profile[s].parameters[i])) {
            next[s] = { ...profile[s], parameters }
            changed = true
        }
    }
    return changed ? next : profile
}
