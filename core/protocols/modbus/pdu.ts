import { DeviceExceptionError, ProtocolError } from '../errors'
import { EXCEPTION_NAMES, FC, MEI_READ_DEVICE_ID, READ_DEVICE_ID_REGULAR } from './constants'

// =============================================================================
// ЗАПРОСЫ
// =============================================================================

export function readRequest(fc: number, start: number, count: number): Uint8Array {
    return new Uint8Array([fc, start >>> 8, start & 0xff, count >>> 8, count & 0xff])
}

export function writeCoilRequest(address: number, on: boolean): Uint8Array {
    return new Uint8Array([FC.WRITE_SINGLE_COIL, address >>> 8, address & 0xff, on ? 0xff : 0x00, 0x00])
}

export function writeRegisterRequest(address: number, value: number): Uint8Array {
    const v = value & 0xffff
    return new Uint8Array([FC.WRITE_SINGLE_REGISTER, address >>> 8, address & 0xff, v >>> 8, v & 0xff])
}

/** 0x10: адрес, количество, число байт, значения. */
export function writeRegistersRequest(address: number, values: number[]): Uint8Array {
    const pdu = new Uint8Array(6 + values.length * 2)
    pdu.set([FC.WRITE_MULTIPLE_REGISTERS, address >>> 8, address & 0xff, values.length >>> 8, values.length & 0xff, values.length * 2])
    values.forEach((v, i) => pdu.set([(v >>> 8) & 0xff, v & 0xff], 6 + i * 2))
    return pdu
}

/** Запрос из 4 байт: FC, MEI, ReadDevIdCode, ObjectId. */
export function readDeviceIdRequest(objectId: number): Uint8Array {
    return new Uint8Array([FC.ENCAPSULATED_INTERFACE, MEI_READ_DEVICE_ID, READ_DEVICE_ID_REGULAR, objectId])
}

// =============================================================================
// ОТВЕТЫ
// =============================================================================

function frameError(message: string): ProtocolError {
    return new ProtocolError('frame', message)
}

/** Проверяет исключение и совпадение функции. Возвращает тот же PDU. */
export function checkResponse(requestFc: number, pdu: Uint8Array): Uint8Array {
    if (pdu.length === 0) throw frameError('Пустой ответ')
    if (pdu[0] === (requestFc | 0x80)) {
        if (pdu.length < 2) throw frameError('Неполный ответ с исключением')
        const code = pdu[1]
        throw new DeviceExceptionError(requestFc, code, EXCEPTION_NAMES[code] ?? 'неизвестная ошибка')
    }
    if (pdu[0] !== requestFc) {
        throw frameError(`Ответ на другую функцию: ожидалась 0x${requestFc.toString(16)}, получена 0x${pdu[0].toString(16)}`)
    }
    return pdu
}

export function parseBitsResponse(pdu: Uint8Array, count: number): number[] {
    if (pdu.length < 2) throw frameError('Слишком короткий ответ')
    const byteCount = pdu[1]
    if (byteCount < Math.ceil(count / 8) || pdu.length < 2 + byteCount) {
        throw frameError(`Неполный ответ: ${byteCount} байт на ${count} бит`)
    }
    const out: number[] = []
    for (let i = 0; i < count; i++) out.push((pdu[2 + (i >> 3)] >> (i & 7)) & 1)
    return out
}

export function parseRegistersResponse(pdu: Uint8Array, count: number): number[] {
    if (pdu.length < 2) throw frameError('Слишком короткий ответ')
    const byteCount = pdu[1]
    if (byteCount % 2 !== 0) throw frameError(`Нечётное число байт в ответе: ${byteCount}`)
    if (byteCount < count * 2 || pdu.length < 2 + byteCount) {
        throw frameError(`Устройство вернуло ${byteCount / 2} регистров, ожидалось ${count}`)
    }
    // Лишние регистры (встречается у эмуляторов) отбрасываются
    const out: number[] = []
    for (let i = 0; i < count; i++) out.push((pdu[2 + i * 2] << 8) | pdu[3 + i * 2])
    return out
}

/** Ответ на 0x05/0x06 повторяет запрос; на 0x10 — адрес и количество. */
export function checkEcho(request: Uint8Array, pdu: Uint8Array): void {
    if (pdu.length < 5) throw frameError('Слишком короткий ответ на запись')
    for (let i = 1; i < 5; i++) {
        if (pdu[i] !== request[i]) throw frameError('Ответ на запись не совпадает с запросом')
    }
}

export interface DeviceIdChunk {
    objects: Map<number, string>
    moreFollows: boolean
    nextObjectId: number
}

export function parseDeviceIdResponse(pdu: Uint8Array): DeviceIdChunk {
    // [FC][MEI][code][conformity][more][next][count] { [id][len][value...] }*
    if (pdu.length < 7 || pdu[1] !== MEI_READ_DEVICE_ID) throw frameError('Некорректный ответ идентификации')

    const objects = new Map<number, string>()
    const count = pdu[6]
    let offset = 7
    for (let i = 0; i < count; i++) {
        if (offset + 2 > pdu.length) throw frameError('Ответ идентификации обрезан')
        const id = pdu[offset]
        const length = pdu[offset + 1]
        if (offset + 2 + length > pdu.length) throw frameError('Ответ идентификации обрезан')
        objects.set(id, decodeIdString(pdu.subarray(offset + 2, offset + 2 + length)))
        offset += 2 + length
    }

    return { objects, moreFollows: pdu[4] === 0xff, nextObjectId: pdu[5] }
}

/** Строки идентификации: побайтно (ASCII/latin1), без \0 и пробелов по краям. */
function decodeIdString(bytes: Uint8Array): string {
    let s = ''
    for (const b of bytes) if (b !== 0) s += String.fromCharCode(b)
    return s.trim()
}