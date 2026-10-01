import {
    getWireScale,
    getEnumOffset,
    isRawValueFamily,
    type ProfileParameter,
    type ParameterValue,
    type ProtocolFamily,
} from '@core/models'
import { CodecError, type WireValue } from './codec'
import { bytesToHex, hexToBytes } from './bytes'
import { canonicalizeNumber } from './precision'

function expectWireNumber(wire: WireValue, key: string): number {
    if (typeof wire !== 'number' || !Number.isFinite(wire)) {
        throw new CodecError('wrong-type', `Параметр ${key}: с устройства пришло не число`)
    }
    return wire
}

/** Сырое значение с устройства → каноническое. */
export function fromWire(p: ProfileParameter, family: ProtocolFamily, wire: WireValue): ParameterValue {
    switch (p.valueType) {
        case 'enum':
            return expectWireNumber(wire, p.key) - getEnumOffset(p, family)

        case 'numeric':
            return canonicalizeNumber(p, expectWireNumber(wire, p.key) * getWireScale(p, family))

        case 'digits':
            return Math.trunc(expectWireNumber(wire, p.key))

        case 'text':
            if (typeof wire !== 'string') throw new CodecError('wrong-type', `Параметр ${p.key}: ожидалась строка`)
            return wire

        case 'bytes':
            if (!(wire instanceof Uint8Array)) throw new CodecError('wrong-type', `Параметр ${p.key}: ожидались байты`)
            return bytesToHex(wire)
    }
}

/**
 * Каноническое значение → сырое для записи.
 * Значение должно быть проверено validateValue заранее; диапазон типа проверит кодек.
 */
export function toWire(p: ProfileParameter, family: ProtocolFamily, value: ParameterValue): WireValue {
    switch (p.valueType) {
        case 'enum':
            if (typeof value !== 'number') throw new CodecError('wrong-type', `Параметр ${p.key}: ожидается число`)
            return value + getEnumOffset(p, family)

        case 'numeric': {
            if (typeof value !== 'number') throw new CodecError('wrong-type', `Параметр ${p.key}: ожидается число`)
            const raw = value / getWireScale(p, family)
            // Для целых на проводе — округление до ближайшего шага (50.05 / 0.01 = 5004.9999… → 5005).
            return isRawValueFamily(family) && p.type.kind === 'int' ? Math.round(raw) : raw
        }

        case 'digits':
            if (typeof value !== 'number') throw new CodecError('wrong-type', `Параметр ${p.key}: ожидается число`)
            return value

        case 'text':
            if (typeof value !== 'string') throw new CodecError('wrong-type', `Параметр ${p.key}: ожидается строка`)
            return value

        case 'bytes': {
            const bytes = typeof value === 'string' ? hexToBytes(value) : null
            if (!bytes) throw new CodecError('wrong-type', `Параметр ${p.key}: ожидается hex-строка`)
            return bytes
        }
    }
}