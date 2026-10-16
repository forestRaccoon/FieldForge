// =============================================================================
// BACnet/IP: КОДИРОВАНИЕ КАДРОВ (ASHRAE 135, Annex J — BVLC, clause 6 — NPDU, clause 20 — APDU)
// =============================================================================
//
// Только то, что нужно конфигуратору: Who-Is / I-Am, ReadProperty, WriteProperty.
// shortcut: без сегментации — ответ больше одного APDU (1476 байт) устройство отклонит (Abort),
// для свойств-скаляров этого достаточно; списки и массивы — когда понадобятся, с сегментацией.

import type { BacnetObjectType, BacnetProperty } from '@core/models'
import type { WireValue } from '@core/values'

export const BVLC_TYPE = 0x81
export const BVLC_UNICAST = 0x0a
export const BVLC_BROADCAST = 0x0b
export const BVLC_FORWARDED = 0x04

export const SERVICE_I_AM = 0
export const SERVICE_WHO_IS = 8
export const SERVICE_READ_PROPERTY = 12
export const SERVICE_WRITE_PROPERTY = 15

export const OBJECT_TYPE_CODES: Record<BacnetObjectType, number> = {
    analogInput: 0,
    analogOutput: 1,
    analogValue: 2,
    binaryInput: 3,
    binaryOutput: 4,
    binaryValue: 5,
    device: 8,
    multiStateInput: 13,
    multiStateOutput: 14,
    multiStateValue: 19,
}

export const PROPERTY_CODES: Record<BacnetProperty | 'vendorIdentifier', number> = {
    presentValue: 85,
    objectName: 77,
    description: 28,
    modelName: 70,
    vendorName: 121,
    vendorIdentifier: 120,
    firmwareRevision: 44,
    applicationSoftwareVersion: 12,
    location: 58,
}

export const APP_TAG = {
    null: 0,
    boolean: 1,
    unsigned: 2,
    signed: 3,
    real: 4,
    double: 5,
    octetString: 6,
    characterString: 7,
    bitString: 8,
    enumerated: 9,
    date: 10,
    time: 11,
    objectId: 12,
} as const

/** Значение прикладного тега после разбора. */
export type BacnetValue =
    | { tag: 'null' }
    | { tag: 'boolean'; value: boolean }
    | { tag: 'number'; value: number; kind: 'unsigned' | 'signed' | 'real' | 'double' | 'enumerated' }
    | { tag: 'string'; value: string }
    | { tag: 'objectId'; type: number; instance: number }
    | { tag: 'other'; appTag: number }

// =============================================================================
// ЗАПИСЬ
// =============================================================================

class Writer {
    private readonly bytes: number[] = []

    u8(v: number): this {
        this.bytes.push(v & 0xff)
        return this
    }

    u16(v: number): this {
        return this.u8(v >> 8).u8(v)
    }

    raw(data: ArrayLike<number>): this {
        for (let i = 0; i < data.length; i++) this.bytes.push(data[i] & 0xff)
        return this
    }

    /** Заголовок тега: номер, класс (контекстный/прикладной), длина. */
    tag(number: number, context: boolean, length: number): this {
        const cls = context ? 0x08 : 0
        const lvt = length <= 4 ? length : 5
        if (number <= 14) this.u8((number << 4) | cls | lvt)
        else this.u8(0xf0 | cls | lvt).u8(number)
        if (length > 4) {
            if (length <= 253) this.u8(length)
            else if (length <= 65535) this.u8(254).u16(length)
            else this.u8(255).raw(uint(length, 4))
        }
        return this
    }

    opening(number: number): this {
        return this.u8((number << 4) | 0x0e)
    }

    closing(number: number): this {
        return this.u8((number << 4) | 0x0f)
    }

    contextUnsigned(number: number, value: number): this {
        const data = minimalUnsigned(value)
        return this.tag(number, true, data.length).raw(data)
    }

    contextObjectId(number: number, type: number, instance: number): this {
        return this.tag(number, true, 4).raw(uint(objectIdOf(type, instance), 4))
    }

    appUnsigned(value: number): this {
        const data = minimalUnsigned(value)
        return this.tag(APP_TAG.unsigned, false, data.length).raw(data)
    }

    appEnumerated(value: number): this {
        const data = minimalUnsigned(value)
        return this.tag(APP_TAG.enumerated, false, data.length).raw(data)
    }

    appReal(value: number): this {
        const b = new Uint8Array(4)
        new DataView(b.buffer).setFloat32(0, value)
        return this.tag(APP_TAG.real, false, 4).raw(b)
    }

    toBytes(): Uint8Array {
        return Uint8Array.from(this.bytes)
    }
}

function uint(value: number, size: number): number[] {
    const out: number[] = []
    for (let i = size - 1; i >= 0; i--) out.push(Math.floor(value / 2 ** (8 * i)) & 0xff)
    return out
}

function minimalUnsigned(value: number): number[] {
    if (!Number.isInteger(value) || value < 0 || value > 0xffffffff) {
        throw new RangeError(`BACnet: беззнаковое значение вне диапазона: ${value}`)
    }
    const size = value <= 0xff ? 1 : value <= 0xffff ? 2 : value <= 0xffffff ? 3 : 4
    return uint(value, size)
}

export function objectIdOf(type: number, instance: number): number {
    return type * 0x400000 + instance
}

// =============================================================================
// КАДРЫ: BVLC + NPDU
// =============================================================================

/** Устройство за BACnet-маршрутизатором: номер удалённой сети и MAC в ней. */
export interface BacnetRoute {
    network: number
    mac: Uint8Array
}

function npdu(expectingReply: boolean, route?: BacnetRoute): number[] {
    if (!route) return [0x01, expectingReply ? 0x04 : 0x00]
    // DNET/DLEN/DADR + hop count 255
    return [0x01, 0x20 | (expectingReply ? 0x04 : 0), ...uint(route.network, 2), route.mac.length, ...route.mac, 0xff]
}

function bvlc(fn: number, body: number[]): Uint8Array {
    const length = body.length + 4
    return Uint8Array.from([BVLC_TYPE, fn, length >> 8, length & 0xff, ...body])
}

/** Who-Is (широковещательно), с диапазоном instance или без. */
export function encodeWhoIs(range?: [number, number]): Uint8Array {
    const w = new Writer().u8(0x10).u8(SERVICE_WHO_IS)
    if (range) w.contextUnsigned(0, range[0]).contextUnsigned(1, range[1])
    return bvlc(BVLC_BROADCAST, [...npdu(false), ...w.toBytes()])
}

function confirmed(invokeId: number, service: number, body: Writer, route?: BacnetRoute): Uint8Array {
    // 0x00 — подтверждаемый запрос без сегментации; 0x05 — принимаем APDU до 1476 байт
    const apdu = [0x00, 0x05, invokeId & 0xff, service, ...body.toBytes()]
    return bvlc(BVLC_UNICAST, [...npdu(true, route), ...apdu])
}

export function encodeReadProperty(
    invokeId: number,
    objectType: number,
    instance: number,
    property: number,
    route?: BacnetRoute
): Uint8Array {
    const body = new Writer().contextObjectId(0, objectType, instance).contextUnsigned(1, property)
    return confirmed(invokeId, SERVICE_READ_PROPERTY, body, route)
}

/** Значение для записи: тип выбирается по классу объекта. */
export type WriteValue = { kind: 'real' | 'unsigned' | 'enumerated'; value: number }

export function encodeWriteProperty(
    invokeId: number,
    objectType: number,
    instance: number,
    property: number,
    value: WriteValue,
    priority: number | null,
    route?: BacnetRoute
): Uint8Array {
    const body = new Writer().contextObjectId(0, objectType, instance).contextUnsigned(1, property).opening(3)
    if (value.kind === 'real') body.appReal(value.value)
    else if (value.kind === 'unsigned') body.appUnsigned(value.value)
    else body.appEnumerated(value.value)
    body.closing(3)
    if (priority !== null) body.contextUnsigned(4, priority)
    return confirmed(invokeId, SERVICE_WRITE_PROPERTY, body, route)
}

// =============================================================================
// РАЗБОР
// =============================================================================

export class DecodeError extends Error {}

class Reader {
    constructor(
        private readonly b: Uint8Array,
        public pos = 0
    ) {}

    get left(): number {
        return this.b.length - this.pos
    }

    u8(): number {
        if (this.pos >= this.b.length) throw new DecodeError('Кадр BACnet короче ожидаемого')
        return this.b[this.pos++]
    }

    u16(): number {
        return (this.u8() << 8) | this.u8()
    }

    take(n: number): Uint8Array {
        if (this.pos + n > this.b.length) throw new DecodeError('Кадр BACnet короче ожидаемого')
        const out = this.b.subarray(this.pos, this.pos + n)
        this.pos += n
        return out
    }

    peek(): number {
        return this.b[this.pos]
    }
}

interface TagHeader {
    number: number
    context: boolean
    /** Для открывающего/закрывающего тега — undefined. */
    length?: number
    opening?: boolean
    closing?: boolean
}

function readTag(r: Reader): TagHeader {
    const first = r.u8()
    let number = first >> 4
    if (number === 0x0f) number = r.u8()
    const context = (first & 0x08) !== 0
    const lvt = first & 0x07
    if (context && lvt === 6) return { number, context, opening: true }
    if (context && lvt === 7) return { number, context, closing: true }
    // Прикладной boolean хранит значение в LVT, данных нет
    if (!context && number === APP_TAG.boolean) return { number, context, length: lvt }
    let length = lvt
    if (lvt === 5) {
        length = r.u8()
        if (length === 254) length = r.u16()
        else if (length === 255) length = r.u16() * 0x10000 + r.u16()
    }
    return { number, context, length }
}

function readUint(data: Uint8Array): number {
    let v = 0
    for (const byte of data) v = v * 256 + byte
    return v
}

function readSigned(data: Uint8Array): number {
    const v = readUint(data)
    const max = 2 ** (8 * data.length)
    return data.length > 0 && data[0] & 0x80 ? v - max : v
}

/** Прикладное значение по заголовку тега. */
function readAppValue(r: Reader, h: TagHeader): BacnetValue {
    const length = h.length ?? 0
    switch (h.number) {
        case APP_TAG.null:
            return { tag: 'null' }
        case APP_TAG.boolean:
            return { tag: 'boolean', value: length !== 0 }
        case APP_TAG.unsigned:
            return { tag: 'number', kind: 'unsigned', value: readUint(r.take(length)) }
        case APP_TAG.signed:
            return { tag: 'number', kind: 'signed', value: readSigned(r.take(length)) }
        case APP_TAG.enumerated:
            return { tag: 'number', kind: 'enumerated', value: readUint(r.take(length)) }
        case APP_TAG.real: {
            const d = r.take(4)
            return { tag: 'number', kind: 'real', value: new DataView(d.buffer, d.byteOffset, 4).getFloat32(0) }
        }
        case APP_TAG.double: {
            const d = r.take(8)
            return { tag: 'number', kind: 'double', value: new DataView(d.buffer, d.byteOffset, 8).getFloat64(0) }
        }
        case APP_TAG.characterString: {
            const d = r.take(length)
            // Первый байт — кодировка: 0 — UTF-8 (ANSI X3.4 совместима), 4 — UCS-2, 5 — ISO 8859-1
            const charset = d[0]
            const text = d.subarray(1)
            const value =
                charset === 4
                    ? new TextDecoder('utf-16be').decode(text)
                    : charset === 5
                        ? new TextDecoder('latin1').decode(text)
                        : new TextDecoder('utf-8').decode(text)
            return { tag: 'string', value: value.replace(/\u0000+$/u, '') }
        }
        case APP_TAG.objectId: {
            const id = readUint(r.take(4))
            return { tag: 'objectId', type: Math.floor(id / 0x400000), instance: id % 0x400000 }
        }
        default:
            r.take(length)
            return { tag: 'other', appTag: h.number }
    }
}

/** Откуда пришёл кадр (для ответов из-за маршрутизатора — SNET/SADR). */
export interface NpduSource {
    network: number
    mac: Uint8Array
}

export type Apdu =
    | { type: 'i-am'; deviceInstance: number; vendorId: number; maxApdu: number }
    | { type: 'who-is' }
    | { type: 'unconfirmed-other' }
    | { type: 'simple-ack'; invokeId: number; service: number }
    | { type: 'complex-ack'; invokeId: number; service: number; segmented: boolean; payload: Uint8Array }
    | { type: 'error'; invokeId: number; service: number; errorClass: number; errorCode: number }
    | { type: 'reject'; invokeId: number; reason: number }
    | { type: 'abort'; invokeId: number; reason: number }
    | { type: 'confirmed-request' }

export interface DecodedFrame {
    apdu: Apdu
    source: NpduSource | null
}

/** BVLC → NPDU → APDU. null — не BACnet/IP или сетевое сообщение (не APDU). */
export function decodeFrame(data: Uint8Array): DecodedFrame | null {
    const r = new Reader(data)
    if (r.left < 4 || r.u8() !== BVLC_TYPE) return null
    const fn = r.u8()
    const length = r.u16()
    if (length !== data.length) throw new DecodeError(`Длина BVLC ${length} не совпадает с кадром ${data.length}`)
    if (fn === BVLC_FORWARDED) r.take(6) // исходный адрес B/IP
    else if (fn !== BVLC_UNICAST && fn !== BVLC_BROADCAST) return null

    // NPDU
    if (r.u8() !== 0x01) throw new DecodeError('Неизвестная версия NPDU')
    const control = r.u8()
    let source: NpduSource | null = null
    if (control & 0x20) {
        r.u16()
        r.take(r.u8())
    }
    if (control & 0x08) {
        const network = r.u16()
        source = { network, mac: r.take(r.u8()).slice() }
    }
    if (control & 0x20) r.u8() // hop count
    if (control & 0x80) return null // сетевое сообщение, не APDU

    const head = r.u8()
    const pduType = head >> 4
    switch (pduType) {
        case 0: // confirmed request — мы клиент, на запросы не отвечаем
            return { apdu: { type: 'confirmed-request' }, source }
        case 1: {
            const service = r.u8()
            if (service === SERVICE_I_AM) return { apdu: decodeIAm(r), source }
            if (service === SERVICE_WHO_IS) return { apdu: { type: 'who-is' }, source }
            return { apdu: { type: 'unconfirmed-other' }, source }
        }
        case 2: {
            const invokeId = r.u8()
            return { apdu: { type: 'simple-ack', invokeId, service: r.u8() }, source }
        }
        case 3: {
            const segmented = (head & 0x08) !== 0
            const invokeId = r.u8()
            if (segmented) r.take(2)
            const service = r.u8()
            return { apdu: { type: 'complex-ack', invokeId, service, segmented, payload: r.take(r.left) }, source }
        }
        case 5: {
            const invokeId = r.u8()
            const service = r.u8()
            const errorClass = expectNumber(readAppValue(r, readTag(r)))
            const errorCode = expectNumber(readAppValue(r, readTag(r)))
            return { apdu: { type: 'error', invokeId, service, errorClass, errorCode }, source }
        }
        case 6:
            return { apdu: { type: 'reject', invokeId: r.u8(), reason: r.u8() }, source }
        case 7:
            return { apdu: { type: 'abort', invokeId: r.u8(), reason: r.u8() }, source }
        default:
            return null
    }
}

function expectNumber(v: BacnetValue): number {
    if (v.tag !== 'number') throw new DecodeError('BACnet: ожидалось число')
    return v.value
}

function decodeIAm(r: Reader): Apdu {
    const id = readAppValue(r, readTag(r))
    if (id.tag !== 'objectId' || id.type !== OBJECT_TYPE_CODES.device) throw new DecodeError('I-Am без объекта device')
    const maxApdu = expectNumber(readAppValue(r, readTag(r)))
    readAppValue(r, readTag(r)) // segmentation supported
    const vendorId = expectNumber(readAppValue(r, readTag(r)))
    return { type: 'i-am', deviceInstance: id.instance, vendorId, maxApdu }
}

/** ReadProperty-ACK: [0] объект, [1] свойство, [2] индекс?, [3] { значение } — берём первое значение. */
export function decodeReadPropertyAck(payload: Uint8Array): BacnetValue {
    const r = new Reader(payload)
    let h = readTag(r)
    r.take(h.length ?? 0) // [0] objectIdentifier
    h = readTag(r)
    r.take(h.length ?? 0) // [1] propertyIdentifier
    h = readTag(r)
    if (h.context && h.number === 2 && !h.opening) {
        r.take(h.length ?? 0) // [2] arrayIndex
        h = readTag(r)
    }
    if (!(h.context && h.number === 3 && h.opening)) throw new DecodeError('ReadProperty-ACK без значения')
    const valueTag = readTag(r)
    if (valueTag.context) throw new DecodeError('ReadProperty-ACK: составное значение не поддерживается')
    return readAppValue(r, valueTag)
}

/** Значение с провода → сырое значение профиля: числа, boolean как 0/1, строки. */
export function toWireValue(value: BacnetValue, key: string): WireValue {
    switch (value.tag) {
        case 'number':
            return value.value
        case 'boolean':
            return value.value ? 1 : 0
        case 'string':
            return value.value
        default:
            throw new DecodeError(`Параметр ${key}: тип значения BACnet не поддерживается`)
    }
}

// =============================================================================
// ТЕКСТЫ ОШИБОК
// =============================================================================

const ERROR_CLASSES: Record<number, string> = {
    0: 'device',
    1: 'object',
    2: 'property',
    3: 'resources',
    4: 'security',
    5: 'services',
    7: 'communication',
}

const ERROR_CODES: Record<number, string> = {
    0: 'other',
    2: 'configuration-in-progress',
    3: 'device-busy',
    9: 'invalid-data-type',
    25: 'operational-problem',
    27: 'read-access-denied',
    31: 'unknown-object',
    32: 'unknown-property',
    37: 'value-out-of-range',
    40: 'write-access-denied',
    42: 'invalid-array-index',
    44: 'not-cov-property',
    47: 'datatype-not-supported',
    50: 'property-is-not-an-array',
}

export function describeBacnetError(errorClass: number, errorCode: number): string {
    return `${ERROR_CLASSES[errorClass] ?? `class ${errorClass}`}: ${ERROR_CODES[errorCode] ?? `code ${errorCode}`}`
}

const REJECT_REASONS: Record<number, string> = {
    0: 'other',
    1: 'buffer-overflow',
    2: 'inconsistent-parameters',
    3: 'invalid-parameter-data-type',
    4: 'invalid-tag',
    5: 'missing-required-parameter',
    6: 'parameter-out-of-range',
    7: 'too-many-arguments',
    8: 'undefined-enumeration',
    9: 'unrecognized-service',
}

const ABORT_REASONS: Record<number, string> = {
    0: 'other',
    1: 'buffer-overflow',
    2: 'invalid-apdu-in-this-state',
    3: 'preempted-by-higher-priority-task',
    4: 'segmentation-not-supported',
}

export function describeReject(reason: number): string {
    return `reject: ${REJECT_REASONS[reason] ?? reason}`
}

export function describeAbort(reason: number): string {
    return `abort: ${ABORT_REASONS[reason] ?? reason}`
}
