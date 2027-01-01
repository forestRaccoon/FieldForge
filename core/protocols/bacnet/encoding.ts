// =============================================================================
// BACnet/IP: КОДИРОВАНИЕ КАДРОВ (ASHRAE 135, Annex J — BVLC, clause 6 — NPDU, clause 20 — APDU)
// =============================================================================
//
// Только то, что нужно конфигуратору и стенду: Who-Is / I-Am, ReadProperty, WriteProperty — запросы и ответы.
// shortcut: без сегментации — ответ больше одного APDU (1476 байт) устройство отклонит (Abort),
// для свойств-скаляров этого достаточно; массивы (object-list) читаются по элементу через arrayIndex.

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
    | { tag: 'bits'; value: boolean[] }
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

    appValue(v: AppValue): this {
        switch (v.kind) {
            case 'string': {
                // Кодировка 0 — UTF-8
                const text = new TextEncoder().encode(v.value)
                return this.tag(APP_TAG.characterString, false, text.length + 1).u8(0).raw(text)
            }
            case 'objectId':
                return this.tag(APP_TAG.objectId, false, 4).raw(uint(objectIdOf(v.type, v.instance), 4))
            case 'bits': {
                const data = new Array<number>(Math.ceil(v.value.length / 8)).fill(0)
                v.value.forEach((bit, i) => {
                    if (bit) data[i >> 3] |= 0x80 >> (i & 7)
                })
                return this.tag(APP_TAG.bitString, false, data.length + 1).u8(data.length * 8 - v.value.length).raw(data)
            }
            case 'null':
                return this.tag(APP_TAG.null, false, 0)
            case 'boolean':
                // Прикладной boolean: значение в LVT, данных нет
                return this.tag(APP_TAG.boolean, false, v.value ? 1 : 0)
            case 'real':
                return this.appReal(v.value)
            case 'double': {
                const b = new Uint8Array(8)
                new DataView(b.buffer).setFloat64(0, v.value)
                return this.tag(APP_TAG.double, false, 8).raw(b)
            }
            case 'signed': {
                const data = minimalSigned(v.value)
                return this.tag(APP_TAG.signed, false, data.length).raw(data)
            }
            case 'unsigned':
                return this.appUnsigned(v.value)
            case 'enumerated':
                return this.appEnumerated(v.value)
        }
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

function minimalSigned(value: number): number[] {
    if (!Number.isInteger(value) || value < -0x80000000 || value > 0x7fffffff) {
        throw new RangeError(`BACnet: целое значение вне диапазона: ${value}`)
    }
    const size = value >= -0x80 && value <= 0x7f ? 1 : value >= -0x8000 && value <= 0x7fff ? 2 : value >= -0x800000 && value <= 0x7fffff ? 3 : 4
    return uint(value < 0 ? value + 2 ** (8 * size) : value, size)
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

/** NPDU подтверждаемого запроса (ждём ответа); за маршрутизатором — DNET/DLEN/DADR + hop count 255. */
function npdu(route?: BacnetRoute): number[] {
    if (!route) return [0x01, 0x04]
    return [0x01, 0x24, ...uint(route.network, 2), route.mac.length, ...route.mac, 0xff]
}

function bvlc(fn: number, body: number[]): Uint8Array {
    const length = body.length + 4
    return Uint8Array.from([BVLC_TYPE, fn, length >> 8, length & 0xff, ...body])
}

/**
 * Who-Is глобальной рассылкой (DNET 0xFFFF): маршрутизаторы пересылают её в свои сети, и отвечают
 * устройства за ними (MS/TP за IP-шлюзом); локальную рассылку маршрутизатор дальше не пускает.
 */
export function encodeWhoIs(range?: [number, number]): Uint8Array {
    const w = new Writer().u8(0x10).u8(SERVICE_WHO_IS)
    if (range) w.contextUnsigned(0, range[0]).contextUnsigned(1, range[1])
    // DNET 0xFFFF, DLEN 0 — все сети; hop count 255
    return bvlc(BVLC_BROADCAST, [0x01, 0x20, 0xff, 0xff, 0x00, 0xff, ...w.toBytes()])
}

function confirmed(invokeId: number, service: number, body: Writer, route?: BacnetRoute): Uint8Array {
    // 0x00 — подтверждаемый запрос без сегментации; 0x05 — принимаем APDU до 1476 байт
    const apdu = [0x00, 0x05, invokeId & 0xff, service, ...body.toBytes()]
    return bvlc(BVLC_UNICAST, [...npdu(route), ...apdu])
}

export function encodeReadProperty(
    invokeId: number,
    objectType: number,
    instance: number,
    property: number,
    route?: BacnetRoute,
    /** Элемент свойства-массива: 0 — длина, с 1 — элементы (object-list по одному). */
    arrayIndex?: number
): Uint8Array {
    const body = new Writer().contextObjectId(0, objectType, instance).contextUnsigned(1, property)
    if (arrayIndex !== undefined) body.contextUnsigned(2, arrayIndex)
    return confirmed(invokeId, SERVICE_READ_PROPERTY, body, route)
}

/** Значение для записи: тип — по классу объекта или по прочитанному значению; null — снять запись с приоритета. */
export type WriteValue =
    | { kind: 'real' | 'double' | 'unsigned' | 'signed' | 'enumerated'; value: number }
    | { kind: 'boolean'; value: boolean }
    | { kind: 'null' }

/** Любое прикладное значение: запись клиента и ответы сервера стенда. */
export type AppValue =
    | WriteValue
    | { kind: 'string'; value: string }
    | { kind: 'objectId'; type: number; instance: number }
    | { kind: 'bits'; value: boolean[] }

export function encodeWriteProperty(
    invokeId: number,
    objectType: number,
    instance: number,
    property: number,
    value: WriteValue,
    priority: number | null,
    route?: BacnetRoute
): Uint8Array {
    const body = new Writer().contextObjectId(0, objectType, instance).contextUnsigned(1, property).opening(3).appValue(value).closing(3)
    if (priority !== null) body.contextUnsigned(4, priority)
    return confirmed(invokeId, SERVICE_WRITE_PROPERTY, body, route)
}

// =============================================================================
// ОТВЕТЫ СЕРВЕРА СТЕНДА
// =============================================================================

/**
 * Кадр сервера (BVLC unicast): from — SNET/SADR, когда отвечает устройство за маршрутизатором стенда;
 * to — DNET/DADR, когда запрос пришёл из-за чужого маршрутизатора.
 */
export function encodeServerFrame(apdu: ArrayLike<number>, from?: BacnetRoute, to?: BacnetRoute): Uint8Array {
    const head = [0x01, (to ? 0x20 : 0) | (from ? 0x08 : 0)]
    if (to) head.push(...uint(to.network, 2), to.mac.length, ...to.mac)
    if (from) head.push(...uint(from.network, 2), from.mac.length, ...from.mac)
    if (to) head.push(0xff)
    return bvlc(BVLC_UNICAST, [...head, ...Array.from(apdu)])
}

/** I-Am-Router-To-Network: стенд — маршрутизатор в сеть своих имитаторов. */
export function encodeIAmRouter(network: number, to?: BacnetRoute): Uint8Array {
    const head = [0x01, 0x80 | (to ? 0x20 : 0)]
    if (to) head.push(...uint(to.network, 2), to.mac.length, ...to.mac, 0xff)
    return bvlc(BVLC_UNICAST, [...head, 0x01, ...uint(network, 2)])
}

/** I-Am: max APDU 1476, без сегментации. */
export function apduIAm(instance: number, vendorId: number): Uint8Array {
    const w = new Writer().u8(0x10).u8(SERVICE_I_AM).appValue({ kind: 'objectId', type: OBJECT_TYPE_CODES.device, instance })
    return w.appUnsigned(1476).appEnumerated(3).appUnsigned(vendorId).toBytes()
}

export function apduReadPropertyAck(invokeId: number, req: PropertyRequest, values: AppValue[]): Uint8Array {
    const w = new Writer().u8(0x30).u8(invokeId).u8(SERVICE_READ_PROPERTY).contextObjectId(0, req.objectType, req.instance).contextUnsigned(1, req.property)
    if (req.index !== undefined) w.contextUnsigned(2, req.index)
    w.opening(3)
    for (const v of values) w.appValue(v)
    return w.closing(3).toBytes()
}

export const apduSimpleAck = (invokeId: number, service: number) => Uint8Array.from([0x20, invokeId, service])
export const apduError = (invokeId: number, service: number, errorClass: number, errorCode: number) =>
    new Writer().u8(0x50).u8(invokeId).u8(service).appEnumerated(errorClass).appEnumerated(errorCode).toBytes()
export const apduReject = (invokeId: number, reason: number) => Uint8Array.from([0x60, invokeId, reason])
/** Abort от сервера (бит SRV). */
export const apduAbort = (invokeId: number, reason: number) => Uint8Array.from([0x71, invokeId, reason])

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
        case APP_TAG.bitString: {
            // Первый байт — число неиспользуемых бит в конце; бит 0 — старший бит первого байта данных
            const d = r.take(length)
            const count = Math.max(0, (d.length - 1) * 8 - (d[0] ?? 0))
            return { tag: 'bits', value: Array.from({ length: count }, (_, i) => (d[1 + (i >> 3)] & (0x80 >> (i & 7))) !== 0) }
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
    | { type: 'who-is'; range: [number, number] | null }
    | { type: 'unconfirmed-other' }
    | { type: 'simple-ack'; invokeId: number; service: number }
    | { type: 'complex-ack'; invokeId: number; service: number; segmented: boolean; payload: Uint8Array }
    | { type: 'error'; invokeId: number; service: number; errorClass: number; errorCode: number }
    | { type: 'reject'; invokeId: number; reason: number }
    | { type: 'abort'; invokeId: number; reason: number }
    | { type: 'confirmed-request'; invokeId: number; service: number; segmented: boolean; payload: Uint8Array }
    /** Сообщение сетевого уровня (Who-Is-Router-To-Network и т. п.). */
    | { type: 'network'; messageType: number; payload: Uint8Array }

export interface DecodedFrame {
    apdu: Apdu
    source: NpduSource | null
    /** DNET/DADR: кому в другой сети (0xFFFF — всем сетям; пустой MAC — всем в сети). */
    destination: NpduSource | null
}

/** BVLC → NPDU → APDU. null — не BACnet/IP. */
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
    let destination: NpduSource | null = null
    if (control & 0x20) {
        const network = r.u16()
        destination = { network, mac: r.take(r.u8()).slice() }
    }
    if (control & 0x08) {
        const network = r.u16()
        source = { network, mac: r.take(r.u8()).slice() }
    }
    if (control & 0x20) r.u8() // hop count
    if (control & 0x80) return { apdu: { type: 'network', messageType: r.u8(), payload: r.take(r.left) }, source, destination }

    const head = r.u8()
    const pduType = head >> 4
    const frame = (apdu: Apdu): DecodedFrame => ({ apdu, source, destination })
    switch (pduType) {
        case 0: {
            // Запрос к серверу стенда; сегментированный — без разбора (сервер ответит Abort)
            const segmented = (head & 0x08) !== 0
            r.u8() // max segments / max APDU
            const invokeId = r.u8()
            if (segmented) r.take(2)
            const service = r.u8()
            return frame({ type: 'confirmed-request', invokeId, service, segmented, payload: r.take(r.left) })
        }
        case 1: {
            const service = r.u8()
            if (service === SERVICE_I_AM) return frame(decodeIAm(r))
            if (service === SERVICE_WHO_IS) return frame({ type: 'who-is', range: decodeWhoIsRange(r) })
            return frame({ type: 'unconfirmed-other' })
        }
        case 2: {
            const invokeId = r.u8()
            return frame({ type: 'simple-ack', invokeId, service: r.u8() })
        }
        case 3: {
            const segmented = (head & 0x08) !== 0
            const invokeId = r.u8()
            if (segmented) r.take(2)
            const service = r.u8()
            return frame({ type: 'complex-ack', invokeId, service, segmented, payload: r.take(r.left) })
        }
        case 5: {
            const invokeId = r.u8()
            const service = r.u8()
            const errorClass = expectNumber(readAppValue(r, readTag(r)))
            const errorCode = expectNumber(readAppValue(r, readTag(r)))
            return frame({ type: 'error', invokeId, service, errorClass, errorCode })
        }
        case 6:
            return frame({ type: 'reject', invokeId: r.u8(), reason: r.u8() })
        case 7:
            return frame({ type: 'abort', invokeId: r.u8(), reason: r.u8() })
        default:
            return null
    }
}

function expectNumber(v: BacnetValue): number {
    if (v.tag !== 'number') throw new DecodeError('BACnet: ожидалось число')
    return v.value
}

/** Who-Is: [0] и [1] — границы instance; без них — все устройства. */
function decodeWhoIsRange(r: Reader): [number, number] | null {
    if (r.left === 0) return null
    const low = readTag(r)
    const from = readUint(r.take(low.length ?? 0))
    const high = readTag(r)
    return [from, readUint(r.take(high.length ?? 0))]
}

/** ReadProperty или WriteProperty к серверу стенда; у записи — значение и приоритет. */
export interface PropertyRequest {
    objectType: number
    instance: number
    property: number
    index?: number
    value?: BacnetValue
    priority?: number
}

export function decodePropertyRequest(payload: Uint8Array, write: boolean): PropertyRequest {
    const r = new Reader(payload)
    let h = readTag(r)
    if (!h.context || h.number !== 0 || h.length !== 4) throw new DecodeError('Запрос без идентификатора объекта')
    const id = readUint(r.take(4))
    h = readTag(r)
    if (!h.context || h.number !== 1) throw new DecodeError('Запрос без свойства')
    const req: PropertyRequest = { objectType: Math.floor(id / 0x400000), instance: id % 0x400000, property: readUint(r.take(h.length ?? 0)) }
    if (r.left === 0) {
        if (write) throw new DecodeError('WriteProperty без значения')
        return req
    }
    h = readTag(r)
    if (h.context && h.number === 2 && !h.opening) {
        req.index = readUint(r.take(h.length ?? 0))
        if (r.left === 0 && !write) return req
        h = readTag(r)
    }
    if (!write || !(h.context && h.number === 3 && h.opening)) throw new DecodeError('Лишние или неверные поля запроса')
    const valueTag = readTag(r)
    if (valueTag.context) throw new DecodeError('Составное значение не поддерживается')
    req.value = readAppValue(r, valueTag)
    if (!readTag(r).closing) throw new DecodeError('Больше одного значения в записи')
    if (r.left > 0) {
        h = readTag(r)
        if (h.context && h.number === 4) req.priority = readUint(r.take(h.length ?? 0))
    }
    return req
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
