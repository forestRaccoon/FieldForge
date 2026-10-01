import type { DigitsParameter } from '@core/models'

export function getDigit(value: number, position: number): number {
    return Math.floor(value / 10 ** position) % 10
}

export function setDigit(value: number, position: number, digit: number): number {
    const weight = 10 ** position
    return value - getDigit(value, position) * weight + digit * weight
}

/** Ширина отображения с ведущими нулями: старший описанный разряд + 1. */
export function getDigitsWidth(p: Pick<DigitsParameter, 'digits'>): number {
    return Math.max(...p.digits.map((d) => d.position)) + 1
}