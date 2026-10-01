// =============================================================================
// ЧИСЛОВЫЕ ХЕЛПЕРЫ (без зависимостей, используются и в схемах, и в values)
// =============================================================================

/** Число знаков после запятой в десятичной записи: 0.01 → 2, 0.5 → 1, 10 → 0, 1e-7 → 7. */
export function decimalsOf(x: number): number {
    if (!Number.isFinite(x)) return 0
    const s = Math.abs(x).toString()
    const e = s.indexOf('e-')
    if (e >= 0) {
        const mantissa = s.slice(0, e)
        const dot = mantissa.indexOf('.')
        return parseInt(s.slice(e + 2), 10) + (dot >= 0 ? mantissa.length - dot - 1 : 0)
    }
    const dot = s.indexOf('.')
    return dot >= 0 ? s.length - dot - 1 : 0
}

/** Округление до decimals знаков, симметричное для отрицательных чисел. */
export function roundTo(x: number, decimals: number): number {
    if (!Number.isFinite(x)) return x
    const d = Math.max(0, Math.min(15, Math.floor(decimals)))
    const f = 10 ** d
    const r = Math.round(Math.abs(x) * f) / f
    if (r === 0) return 0
    return x < 0 ? -r : r
}

/** Кратно ли value шагу step с учётом погрешности float (0.3 / 0.1 → да). */
export function isMultipleOf(value: number, step: number): boolean {
    if (!(step > 0) || !Number.isFinite(step)) return true
    const q = value / step
    return Math.abs(q - Math.round(q)) <= 1e-9 * Math.max(1, Math.abs(q))
}

export function hex(n: number, width: number): string {
    return `0x${n.toString(16).toUpperCase().padStart(width, '0')}`
}