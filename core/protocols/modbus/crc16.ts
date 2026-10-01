const TABLE = (() => {
    const table = new Uint16Array(256)
    for (let i = 0; i < 256; i++) {
        let c = i
        for (let j = 0; j < 8; j++) c = c & 1 ? (c >>> 1) ^ 0xa001 : c >>> 1
        table[i] = c
    }
    return table
})()

export function crc16(data: Uint8Array, length = data.length): number {
    let crc = 0xffff
    for (let i = 0; i < length; i++) crc = (crc >>> 8) ^ TABLE[(crc ^ data[i]) & 0xff]
    return crc
}

/** Добавляет CRC (младший байт первым). */
export function appendCrc(frame: Uint8Array): Uint8Array {
    const out = new Uint8Array(frame.length + 2)
    out.set(frame)
    const crc = crc16(frame)
    out[frame.length] = crc & 0xff
    out[frame.length + 1] = crc >>> 8
    return out
}

export function checkCrc(frame: Uint8Array): boolean {
    if (frame.length < 3) return false
    const crc = crc16(frame, frame.length - 2)
    return frame[frame.length - 2] === (crc & 0xff) && frame[frame.length - 1] === crc >>> 8
}