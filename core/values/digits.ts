import type { DigitsParameter, EnumParameter } from '@core/models'

export function getDigit(value: number, position: number, radix = 10): number {
    return Math.floor(value / radix ** position) % radix
}

export function setDigit(value: number, position: number, digit: number, radix = 10): number {
    const weight = radix ** position
    return value - getDigit(value, position, radix) * weight + digit * weight
}

/** Ширина отображения с ведущими нулями: старший описанный разряд + 1. */
export function getDigitsWidth(p: Pick<DigitsParameter, 'digits'>): number {
    return Math.max(...p.digits.map((d) => d.position)) + 1
}

/**
 * Описан только разряд единиц (остальные — резерв): по сути это обычный список — так его и показываем
 * и редактируем (значение — сама цифра, прочие разряды нулевые).
 */
export function asSingleDigitEnum(p: DigitsParameter): EnumParameter | null {
    if (p.digits.length !== 1 || p.digits[0].position !== 0) return null
    const { digits, radix: _radix, ...rest } = p
    return { ...rest, valueType: 'enum', values: digits[0].values }
}

/** 0012 — десятичные разряды, 0x12 — полубайты. */
export function formatDigits(p: Pick<DigitsParameter, 'digits'> & { radix?: number }, value: number): string {
    const radix = p.radix ?? 10
    const text = value.toString(radix).toUpperCase().padStart(getDigitsWidth(p), '0')
    return radix === 16 ? `0x${text}` : text
}
