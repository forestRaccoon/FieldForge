// =============================================================================
// HEX ↔ БАЙТЫ (каноническое значение valueType "bytes" — hex-строка "0A FF 10")
// =============================================================================

export function bytesToHex(bytes: Uint8Array, separator = ' '): string {
    return Array.from(bytes, (b) => b.toString(16).toUpperCase().padStart(2, '0')).join(separator)
}

/** Принимает "0AFF10", "0a ff 10", "0x0AFF10". null — некорректная строка. */
export function hexToBytes(text: string): Uint8Array | null {
    let s = text.trim().replace(/[\s:-]/g, '')
    if (s.startsWith('0x') || s.startsWith('0X')) s = s.slice(2)
    if (s.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(s)) return null
    const out = new Uint8Array(s.length / 2)
    for (let i = 0; i < out.length; i++) out[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16)
    return out
}

export function concatBytes(chunks: Uint8Array[]): Uint8Array {
    const total = chunks.reduce((n, c) => n + c.length, 0)
    const out = new Uint8Array(total)
    let offset = 0
    for (const c of chunks) {
        out.set(c, offset)
        offset += c.length
    }
    return out
}

export function padBytes(bytes: Uint8Array, size: number): Uint8Array {
    if (bytes.length >= size) return bytes
    const out = new Uint8Array(size)
    out.set(bytes)
    return out
}