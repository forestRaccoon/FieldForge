import crypto from 'node:crypto'
import { promisify } from 'node:util'

const scrypt = promisify(crypto.scrypt)

/** Хеш из core/system/settings.ts (hashPassword): scrypt:<соль base64>:<хеш base64>. */
export async function verifyPassword(password, stored) {
    const [scheme, salt, hash] = String(stored).split(':')
    if (scheme !== 'scrypt' || !salt || !hash) return false
    const expected = Buffer.from(hash, 'base64')
    const actual = await scrypt(password, Buffer.from(salt, 'base64'), expected.length)
    return crypto.timingSafeEqual(actual, expected)
}
