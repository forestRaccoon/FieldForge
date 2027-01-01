import { appendCrc } from './crc16'
import { FC } from './constants'

// =============================================================================
// RTU
// =============================================================================

export const RTU_MAX_FRAME = 256

export function buildRtuFrame(unit: number, pdu: Uint8Array): Uint8Array {
    const frame = new Uint8Array(1 + pdu.length)
    frame[0] = unit
    frame.set(pdu, 1)
    return appendCrc(frame)
}

/**
 * Полная длина RTU-кадра ответа по уже пришедшим байтам.
 * Длина определяется по функции в самом кадре, а не по запросу, —
 * так корректно пропускаются чужие (опоздавшие) ответы.
 * null — байтов пока мало; -1 — кадр не распознан.
 */
export function getRtuFrameLength(buf: Uint8Array): number | null {
    if (buf.length < 2) return null
    const fc = buf[1]
    if (fc & 0x80) return 5 // [unit][fc|0x80][code][crc][crc]

    switch (fc) {
        case FC.READ_COILS:
        case FC.READ_DISCRETE_INPUTS:
        case FC.READ_HOLDING_REGISTERS:
        case FC.READ_INPUT_REGISTERS:
            return buf.length < 3 ? null : 5 + buf[2]

        case FC.WRITE_SINGLE_COIL:
        case FC.WRITE_SINGLE_REGISTER:
            return 8

        case FC.ENCAPSULATED_INTERFACE: {
            // [unit][fc][mei][code][conf][more][next][count] { [id][len][value] }* [crc][crc]
            if (buf.length < 8) return null
            let offset = 8
            for (let i = 0; i < buf[7]; i++) {
                if (buf.length < offset + 2) return null
                offset += 2 + buf[offset + 1]
            }
            return offset + 2
        }

        default:
            return -1
    }
}

/**
 * Полная длина RTU-кадра запроса — для сервера (стенд связи).
 * null — байтов пока мало; -1 — функция неизвестна (кадр отбросит пауза на линии).
 */
export function getRtuRequestLength(buf: Uint8Array): number | null {
    if (buf.length < 2) return null
    switch (buf[1]) {
        case FC.READ_COILS:
        case FC.READ_DISCRETE_INPUTS:
        case FC.READ_HOLDING_REGISTERS:
        case FC.READ_INPUT_REGISTERS:
        case FC.WRITE_SINGLE_COIL:
        case FC.WRITE_SINGLE_REGISTER:
            return 8
        case 0x0f:
        case FC.WRITE_MULTIPLE_REGISTERS:
            // [unit][fc][start×2][count×2][n][data×n][crc×2]
            return buf.length < 7 ? null : 9 + buf[6]
        case FC.ENCAPSULATED_INTERFACE:
            return 7 // [unit][fc][mei][code][object][crc×2]
        default:
            return -1
    }
}

/** Межкадровая пауза: 3.5 символа; выше 19200 бод — фиксированные 1.75 мс (спецификация). */
export function getRtuSilenceMs(o: { baudRate: number; dataBits: number; parity: string; stopBits: number }): number {
    if (o.baudRate > 19200) return 2
    const bitsPerChar = 1 + o.dataBits + (o.parity === 'none' ? 0 : 1) + o.stopBits
    return Math.max(2, Math.ceil((3.5 * bitsPerChar * 1000) / o.baudRate))
}

// =============================================================================
// MBAP (Modbus TCP)
// =============================================================================

export const MBAP_HEADER = 7
/** Unit ID + PDU (до 253 байт). */
export const MBAP_MAX_LENGTH = 254

export function buildMbapFrame(transactionId: number, unit: number, pdu: Uint8Array): Uint8Array {
    const frame = new Uint8Array(MBAP_HEADER + pdu.length)
    const length = pdu.length + 1
    frame[0] = transactionId >>> 8
    frame[1] = transactionId & 0xff
    frame[2] = 0 // Protocol ID
    frame[3] = 0
    frame[4] = length >>> 8
    frame[5] = length & 0xff
    frame[6] = unit
    frame.set(pdu, MBAP_HEADER)
    return frame
}