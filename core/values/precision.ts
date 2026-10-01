import { decimalsOf, roundTo, type NumericParameter } from '@core/models'

/**
 * Точность хранения канонического значения (знаков после запятой).
 * int: шаг scale, но не меньше decimals. float: decimals, если задан;
 * иначе null — значение округляется до значащих цифр типа.
 */
export function getValuePrecision(p: NumericParameter): number | null {
    if (p.type.kind === 'int') return Math.max(decimalsOf(p.scale ?? 1), p.decimals ?? 0)
    return p.decimals ?? null
}

/** Знаков после запятой при отображении. null — показывать по значащим цифрам. */
export function getDisplayDecimals(p: NumericParameter): number | null {
    if (p.decimals !== undefined) return p.decimals
    return p.type.kind === 'int' ? decimalsOf(p.scale ?? 1) : null
}

function significantDigits(p: NumericParameter): number {
    return p.type.kind === 'float' && p.type.size === 8 ? 15 : 7
}

/** Убирает погрешность float: 0.30000000000000004 → 0.3, 49.99999809 → 50 (float32). */
export function canonicalizeNumber(p: NumericParameter, value: number): number {
    if (!Number.isFinite(value)) return value
    const precision = getValuePrecision(p)
    if (precision !== null) return roundTo(value, precision)
    const r = Number(value.toPrecision(significantDigits(p)))
    return r === 0 ? 0 : r
}