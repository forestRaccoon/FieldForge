import {
    findInvalidDigit,
    getIntRange,
    isMultipleOf,
    type ProfileParameter,
    type ParameterValue,
} from '@core/models'
import { hexToBytes } from './bytes'
import { getNumericRange } from './range'

export type ValueIssueCode =
    | 'wrong-type'
    | 'not-a-number'
    | 'not-integer'
    | 'below-min'
    | 'above-max'
    | 'not-multiple'
    | 'not-in-values'
    | 'invalid-digit'
    | 'too-long'
    | 'not-ascii'
    | 'invalid-hex'

export interface ValueIssue {
    code: ValueIssueCode
    params?: Record<string, string | number>
}

const encoder = new TextEncoder()

/** Проверка канонического значения перед записью. null — значение допустимо. */
export function validateValue(p: ProfileParameter, value: ParameterValue): ValueIssue | null {
    switch (p.valueType) {
        case 'enum': {
            if (typeof value !== 'number') return { code: 'wrong-type' }
            if (!Number.isInteger(value)) return { code: 'not-integer' }
            if (!Object.prototype.hasOwnProperty.call(p.values, String(value))) {
                return { code: 'not-in-values', params: { value } }
            }
            return null
        }

        case 'numeric': {
            if (typeof value !== 'number' || !Number.isFinite(value)) return { code: 'not-a-number' }
            const range = getNumericRange(p)
            if (value < range.min) return { code: 'below-min', params: { min: range.min } }
            if (value > range.max) return { code: 'above-max', params: { max: range.max } }
            if (p.type.kind === 'int') {
                const step = p.scale ?? 1
                if (!isMultipleOf(value, step)) return { code: 'not-multiple', params: { step } }
            }
            return null
        }

        case 'digits': {
            if (typeof value !== 'number') return { code: 'wrong-type' }
            if (!Number.isInteger(value) || value < 0) return { code: 'not-integer' }
            if (p.type.kind === 'int') {
                const max = getIntRange(p.type).max
                if (value > max) return { code: 'above-max', params: { max } }
            }
            const bad = findInvalidDigit(p, value)
            if (bad) return { code: 'invalid-digit', params: { position: bad.position, digit: bad.digit } }
            return null
        }

        case 'text': {
            if (typeof value !== 'string') return { code: 'wrong-type' }
            if (p.type.kind !== 'string') return { code: 'wrong-type' }
            if (p.type.encoding === 'ascii' && /[^\x00-\x7f]/.test(value)) return { code: 'not-ascii' }
            const size = encoder.encode(value).length
            if (size > p.type.maxSize) return { code: 'too-long', params: { max: p.type.maxSize, actual: size } }
            return null
        }

        case 'bytes': {
            if (typeof value !== 'string') return { code: 'wrong-type' }
            const bytes = hexToBytes(value)
            if (!bytes) return { code: 'invalid-hex' }
            if (p.type.kind === 'octets' && bytes.length > p.type.maxSize) {
                return { code: 'too-long', params: { max: p.type.maxSize, actual: bytes.length } }
            }
            return null
        }
    }
}