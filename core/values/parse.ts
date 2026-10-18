import type { ProfileParameter, ParameterValue } from '@core/models'
import { bytesToHex, hexToBytes } from './bytes'
import { canonicalizeNumber } from './precision'
import { validateValue, type ValueIssue } from './validate'

export type ParseResult = { ok: true; value: ParameterValue } | { ok: false; issue: ValueIssue }

const INT_RE = /^[+-]?\d+$/
const HEX_RE = /^0x[0-9a-f]+$/i
const NUMBER_RE = /^[+-]?(\d+([.,]\d*)?|[.,]\d+)([eE][+-]?\d+)?$/

/**
 * Ввод пользователя → каноническое значение с проверкой.
 * Кратность шагу не «исправляется» молча: 50.05 при шаге 0.1 — ошибка, а не 50.1.
 */
export function parseInput(p: ProfileParameter, input: string): ParseResult {
    const text = input.trim()
    let value: ParameterValue

    switch (p.valueType) {
        case 'enum':
            if (!INT_RE.test(text)) return { ok: false, issue: { code: 'not-integer' } }
            value = Number(text)
            break

        case 'digits':
            // Полубайтовые разряды вводятся как 0x12 (так их показывает ПЧ)
            if (p.radix === 16 && HEX_RE.test(text)) value = parseInt(text.slice(2), 16)
            else if (INT_RE.test(text)) value = Number(text)
            else return { ok: false, issue: { code: 'not-integer' } }
            break

        case 'numeric': {
            if (!NUMBER_RE.test(text)) return { ok: false, issue: { code: 'not-a-number' } }
            const n = Number(text.replace(',', '.'))
            if (!Number.isFinite(n)) return { ok: false, issue: { code: 'not-a-number' } }
            value = p.type.kind === 'float' ? canonicalizeNumber(p, n) : n
            break
        }

        case 'text':
            value = input
            break

        case 'bytes': {
            const bytes = hexToBytes(text)
            if (!bytes) return { ok: false, issue: { code: 'invalid-hex' } }
            value = bytesToHex(bytes)
            break
        }
    }

    const issue = validateValue(p, value)
    if (issue) return { ok: false, issue }
    // Для int: после проверки кратности убираем погрешность ввода (0.30000000000000004 → 0.3).
    if (p.valueType === 'numeric' && typeof value === 'number') value = canonicalizeNumber(p, value)
    return { ok: true, value }
}