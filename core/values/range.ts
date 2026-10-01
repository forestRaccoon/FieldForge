import { getIntRange, roundTo, type NumericParameter } from '@core/models'
import { FLOAT32_MAX } from './codec'
import { getValuePrecision } from './precision'

/** Допустимый диапазон в инженерных единицах: min/max профиля, иначе — из типа и scale. */
export function getNumericRange(p: NumericParameter): { min: number; max: number } {
    let lo = -Number.MAX_VALUE
    let hi = Number.MAX_VALUE

    if (p.type.kind === 'int') {
        const scale = p.scale ?? 1
        const raw = getIntRange(p.type)
        const precision = getValuePrecision(p) ?? 0
        lo = roundTo(raw.min * scale, precision)
        hi = roundTo(raw.max * scale, precision)
    } else if (p.type.kind === 'float' && p.type.size === 4) {
        lo = -FLOAT32_MAX
        hi = FLOAT32_MAX
    }
    // Остальные type для numeric отсекает схема.

    return { min: p.min ?? lo, max: p.max ?? hi }
}