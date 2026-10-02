import { getIntRange, describeType, type ParameterType } from '@core/models'
import { padBytes } from './bytes'

export type Endian = 'be' | 'le'

/** Сырое значение на проводе: число (bool/int/float), строка (string), байты (octets). */
export type WireValue = number | string | Uint8Array

export type CodecErrorCode = 'short-buffer' | 'out-of-range' | 'wrong-type' | 'too-long' | 'not-ascii'

const CODEC_ERROR_MARK = Symbol.for('field-forge.codec-error')

function mark(target: object, symbol: symbol): void {
    Object.defineProperty(target, symbol, { value: true, enumerable: false, configurable: true })
}

export class CodecError extends Error {
    readonly code: CodecErrorCode
    readonly params: Record<string, string | number>

    constructor(code: CodecErrorCode, message: string, params: Record<string, string | number> = {}) {
        super(message)
        this.name = 'CodecError'
        this.code = code
        this.params = params
        mark(this, CODEC_ERROR_MARK)
    }
}

export function isCodecError(e: unknown): e is CodecError {
    return (
        e instanceof CodecError ||
        (typeof e === 'object' && e !== null && (e as Record<symbol, unknown>)[CODEC_ERROR_MARK] === true)
    )
}

export const FLOAT32_MAX = 3.4028234663852886e38

const decoder = new TextDecoder('utf-8', { fatal: false })
const encoder = new TextEncoder()

/** Размер в байтах для типов фиксированной длины; null — для string/octets. */
export function getFixedSize(type: ParameterType): number | null {
    switch (type.kind) {
        case 'bool':
            return 1
        case 'int':
        case 'float':
            return type.size
        case 'string':
        case 'octets':
            return null
    }
}

function view(bytes: Uint8Array, size: number, type: ParameterType): DataView {
    if (bytes.length < size) {
        throw new CodecError('short-buffer', `Для ${describeType(type)} нужно ${size} байт, получено ${bytes.length}`, {
            expected: size,
            actual: bytes.length,
        })
    }
    return new DataView(bytes.buffer, bytes.byteOffset, size)
}

// =============================================================================
// ДЕКОДИРОВАНИЕ
// =============================================================================

export function decodeWire(bytes: Uint8Array, type: ParameterType, endian: Endian): WireValue {
    const le = endian === 'le'
    switch (type.kind) {
        case 'bool':
            return view(bytes, 1, type).getUint8(0) !== 0 ? 1 : 0

        case 'int': {
            const v = view(bytes, type.size, type)
            switch (type.size) {
                case 1:
                    return type.signed ? v.getInt8(0) : v.getUint8(0)
                case 2:
                    return type.signed ? v.getInt16(0, le) : v.getUint16(0, le)
                case 4:
                    return type.signed ? v.getInt32(0, le) : v.getUint32(0, le)
            }
            break
        }

        case 'float': {
            const v = view(bytes, type.size, type)
            return type.size === 4 ? v.getFloat32(0, le) : v.getFloat64(0, le)
        }

        case 'string': {
            const limited = bytes.subarray(0, type.maxSize)
            const zero = limited.indexOf(0)
            const text = decoder.decode(zero >= 0 ? limited.subarray(0, zero) : limited)
            return text.replace(/[\s\u0000]+$/u, '')
        }

        case 'octets':
            return bytes.slice(0, type.maxSize)
    }
    throw new CodecError('wrong-type', `Неподдерживаемый тип ${describeType(type)}`)
}

// =============================================================================
// КОДИРОВАНИЕ
// =============================================================================

export interface EncodeOptions {
    /** Дополнить нулями до размера (строки и octets в регистрах Modbus). */
    padTo?: number
}

function expectNumber(value: WireValue, type: ParameterType): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new CodecError('wrong-type', `Для ${describeType(type)} ожидается число`)
    }
    return value
}

export function encodeWire(
    value: WireValue,
    type: ParameterType,
    endian: Endian,
    options: EncodeOptions = {}
): Uint8Array {
    const le = endian === 'le'

    switch (type.kind) {
        case 'bool': {
            const v = expectNumber(value, type)
            if (v !== 0 && v !== 1) throw new CodecError('out-of-range', 'bool принимает только 0 и 1', { min: 0, max: 1 })
            return new Uint8Array([v])
        }

        case 'int': {
            const v = expectNumber(value, type)
            const range = getIntRange(type)
            if (!Number.isInteger(v) || v < range.min || v > range.max) {
                throw new CodecError(
                    'out-of-range',
                    `Значение ${v} вне диапазона ${describeType(type)}: ${range.min}…${range.max}`,
                    { min: range.min, max: range.max, value: v }
                )
            }
            const out = new Uint8Array(type.size)
            const dv = new DataView(out.buffer)
            if (type.size === 1) {
                if (type.signed) dv.setInt8(0, v)
                else dv.setUint8(0, v)
            } else if (type.size === 2) {
                if (type.signed) dv.setInt16(0, v, le)
                else dv.setUint16(0, v, le)
            } else {
                if (type.signed) dv.setInt32(0, v, le)
                else dv.setUint32(0, v, le)
            }
            return out
        }

        case 'float': {
            const v = expectNumber(value, type)
            if (type.size === 4 && Math.abs(v) > FLOAT32_MAX) {
                throw new CodecError('out-of-range', `Значение ${v} вне диапазона float32`, {
                    min: -FLOAT32_MAX,
                    max: FLOAT32_MAX,
                    value: v,
                })
            }
            const out = new Uint8Array(type.size)
            const dv = new DataView(out.buffer)
            if (type.size === 4) dv.setFloat32(0, v, le)
            else dv.setFloat64(0, v, le)
            return out
        }

        case 'string': {
            if (typeof value !== 'string') throw new CodecError('wrong-type', 'Ожидается строка')
            if (type.encoding === 'ascii' && /[^\x00-\x7f]/.test(value)) {
                throw new CodecError('not-ascii', 'Строка содержит символы вне ASCII')
            }
            const bytes = encoder.encode(value)
            if (bytes.length > type.maxSize) {
                throw new CodecError('too-long', `Длина ${bytes.length} байт больше ${type.maxSize}`, {
                    max: type.maxSize,
                    actual: bytes.length,
                })
            }
            return options.padTo ? padBytes(bytes, options.padTo) : bytes
        }

        case 'octets': {
            if (!(value instanceof Uint8Array)) throw new CodecError('wrong-type', 'Ожидается массив байт')
            if (value.length > type.maxSize) {
                throw new CodecError('too-long', `Длина ${value.length} байт больше ${type.maxSize}`, {
                    max: type.maxSize,
                    actual: value.length,
                })
            }
            return options.padTo ? padBytes(value, options.padTo) : value
        }
    }
}