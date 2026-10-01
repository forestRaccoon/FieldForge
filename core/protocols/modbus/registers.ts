import type { ByteOrder, ParameterType } from '@core/models'
import { decodeWire, encodeWire, type WireValue } from '@core/values'

export function registersToBytes(registers: number[]): Uint8Array {
    const out = new Uint8Array(registers.length * 2)
    registers.forEach((r, i) => {
        out[i * 2] = (r >>> 8) & 0xff
        out[i * 2 + 1] = r & 0xff
    })
    return out
}

export function bytesToRegisters(bytes: Uint8Array): number[] {
    const out: number[] = []
    for (let i = 0; i + 1 < bytes.length; i += 2) out.push((bytes[i] << 8) | bytes[i + 1])
    return out
}

/**
 * swapWords — обратный порядок регистров (для 2 и 4 регистров),
 * swapBytes — обмен байтов внутри каждого регистра.
 * Для одного регистра swapWords ничего не меняет.
 */
function reorder(bytes: Uint8Array, byteOrder: ByteOrder): Uint8Array {
    if (!byteOrder.swapBytes && !byteOrder.swapWords) return bytes
    const words = bytes.length / 2
    const out = new Uint8Array(bytes.length)
    for (let i = 0; i < words; i++) {
        const src = byteOrder.swapWords ? words - 1 - i : i
        const hi = bytes[src * 2]
        const lo = bytes[src * 2 + 1]
        out[i * 2] = byteOrder.swapBytes ? lo : hi
        out[i * 2 + 1] = byteOrder.swapBytes ? hi : lo
    }
    return out
}

/** byteOrder относится к числам. Строки и octets читаются как есть. */
function appliesByteOrder(type: ParameterType): boolean {
    return type.kind === 'int' || type.kind === 'float'
}

export function decodeRegisters(registers: number[], type: ParameterType, byteOrder: ByteOrder): WireValue {
    let bytes = registersToBytes(registers)
    if (appliesByteOrder(type)) bytes = reorder(bytes, byteOrder)
    return decodeWire(bytes, type, 'be')
}

/** span — число регистров параметра; строки и octets дополняются нулями до него. */
export function encodeRegisters(
    value: WireValue,
    type: ParameterType,
    byteOrder: ByteOrder,
    span: number
): number[] {
    let bytes = encodeWire(value, type, 'be', { padTo: span * 2 })
    if (appliesByteOrder(type)) bytes = reorder(bytes, byteOrder)
    return bytesToRegisters(bytes)
}