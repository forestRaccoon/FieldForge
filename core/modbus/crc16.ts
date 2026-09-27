// =============================================================================
// CRC16 ДЛЯ MODBUS RTU
// =============================================================================

/**
 * Таблица предвычисленных значений CRC16 (полином 0xA001).
 * Ускоряет расчёт: вместо побитового цикла — поиск в таблице.
 */
const CRC_TABLE: Uint16Array = (() => {
    const table = new Uint16Array(256)
    for (let i = 0; i < 256; i++) {
        let crc = i
        for (let j = 0; j < 8; j++) {
            crc = crc & 0x0001 ? (crc >> 1) ^ 0xa001 : crc >> 1
        }
        table[i] = crc
    }
    return table
})()

/**
 * Вычисляет CRC16 для буфера. Возвращает 16-битное число.
 *
 * Modbus RTU использует CRC16 с полиномом 0xA001 (отражённый 0x8005),
 * начальное значение 0xFFFF.
 */
export function crc16(buffer: Buffer): number {
    let crc = 0xffff
    for (let i = 0; i < buffer.length; i++) {
        const index = (crc ^ buffer[i]) & 0xff
        crc = (crc >> 8) ^ CRC_TABLE[index]
    }
    return crc
}

/**
 * Возвращает CRC16 в виде двух байт в порядке Modbus: сначала младший, потом старший.
 */
export function crc16Bytes(buffer: Buffer): Buffer {
    const crc = crc16(buffer)
    const result = Buffer.alloc(2)
    result.writeUInt16LE(crc, 0)
    return result
}

/**
 * Проверяет CRC16 у RTU-фрейма.
 * Последние два байта — CRC, остальное — данные.
 * Возвращает true, если CRC совпадает.
 */
export function verifyCrc16(frame: Buffer): boolean {
    if (frame.length < 3) return false
    const data = frame.subarray(0, frame.length - 2)
    const received = frame.readUInt16LE(frame.length - 2)
    const computed = crc16(data)
    return received === computed
}