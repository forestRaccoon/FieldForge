import {
    roundTo,
    getParameterDefault,
    isReadable,
    type Profile,
    type ProfileParameter,
    type ParameterValue,
} from '@core/models'
import { getValuePrecision } from './precision'

export function valuesEqual(
    p: ProfileParameter,
    a: ParameterValue | undefined,
    b: ParameterValue | undefined
): boolean {
    if (a === undefined || b === undefined) return a === b
    if (p.valueType === 'numeric' && typeof a === 'number' && typeof b === 'number') {
        const precision = getValuePrecision(p)
        if (precision !== null) return roundTo(a, precision) === roundTo(b, precision)
        return Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b))
    }
    return a === b
}

export function isDefaultValue(p: ProfileParameter, value: ParameterValue): boolean {
    const d = getParameterDefault(p)
    return d !== undefined && valuesEqual(p, value, d)
}

/**
 * Базовое значение ячейки, с которым сравнивается правка:
 * прочитанное в этой сессии → сохранённое в проекте → default профиля.
 */
export function getBaseValue(
    p: ProfileParameter,
    read: ParameterValue | undefined,
    stored: ParameterValue | undefined
): ParameterValue | undefined {
    return read ?? stored ?? getParameterDefault(p)
}

/**
 * Снимок для файла проекта: только configuration, только читаемые параметры,
 * только значения, отличающиеся от default.
 * read — прочитанное в этой сессии; stored — то, что было в файле (для нечитанных в этой сессии).
 */
export function buildConfigurationSnapshot(
    profile: Profile,
    stored: Record<string, ParameterValue>,
    read: Record<string, ParameterValue>
): Record<string, ParameterValue> {
    const snapshot: Record<string, ParameterValue> = {}
    for (const p of profile.configuration.parameters) {
        if (!isReadable(p)) continue
        const value = read[p.key] ?? stored[p.key]
        if (value === undefined || isDefaultValue(p, value)) continue
        snapshot[p.key] = value
    }
    return snapshot
}