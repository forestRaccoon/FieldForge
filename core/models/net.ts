import { z } from 'zod'

// =============================================================================
// IPv4 И ПОДСЕТИ (без битовых операций — нет проблем со знаком)
// =============================================================================

/** Предел сканирования одной подсети: /20 и уже. */
export const MAX_SCAN_HOSTS = 4096

export function ipv4ToNumber(ip: string): number | null {
    const parts = ip.trim().split('.')
    if (parts.length !== 4) return null
    let n = 0
    for (const part of parts) {
        if (!/^\d{1,3}$/.test(part)) return null
        const v = Number(part)
        if (v > 255) return null
        n = n * 256 + v
    }
    return n
}

export function numberToIpv4(n: number): string {
    return [24, 16, 8, 0].map((shift) => Math.floor(n / 2 ** shift) % 256).join('.')
}

export interface Cidr {
    /** Адрес сети (база, выровненная по маске). */
    network: number
    prefix: number
}

export function parseCidr(value: string): Cidr | null {
    const m = /^([^/]+)\/(\d{1,2})$/.exec(value.trim())
    if (!m) return null
    const ip = ipv4ToNumber(m[1])
    const prefix = Number(m[2])
    if (ip === null || prefix > 32) return null
    const size = 2 ** (32 - prefix)
    return { network: Math.floor(ip / size) * size, prefix }
}

export function formatCidr(c: Cidr): string {
    return `${numberToIpv4(c.network)}/${c.prefix}`
}

/** Число адресов хостов: без адреса сети и широковещательного (кроме /31, /32). */
export function getCidrHostCount(prefix: number): number {
    const size = 2 ** (32 - prefix)
    return prefix >= 31 ? size : size - 2
}

export function* iterateCidrHosts(c: Cidr): Generator<string> {
    const size = 2 ** (32 - c.prefix)
    const first = c.prefix >= 31 ? c.network : c.network + 1
    const last = c.prefix >= 31 ? c.network + size - 1 : c.network + size - 2
    for (let n = first; n <= last; n++) yield numberToIpv4(n)
}

export const Ipv4Schema = z.string().ip({ version: 'v4', message: 'Ожидается IPv4-адрес' })

export const CidrSchema = z
    .string()
    .refine((s) => parseCidr(s) !== null, 'Ожидается подсеть вида 192.168.1.0/24')