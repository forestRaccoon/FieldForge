import type { DigitsParameter } from '@core/models'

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

/** 0012 — десятичные разряды, 0x12 — полубайты. */
export function formatDigits(p: Pick<DigitsParameter, 'digits'> & { radix?: number }, value: number): string {
    const radix = p.radix ?? 10
    const text = value.toString(radix).toUpperCase().padStart(getDigitsWidth(p), '0')
    return radix === 16 ? `0x${text}` : text
}
