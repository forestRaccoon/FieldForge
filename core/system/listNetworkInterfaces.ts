import os from 'node:os'
import { getCidrHostCount, numberToIpv4, parseCidr, type NetworkInterfaceInfo } from '@core/models'
import { createLogger } from '@core/utils/logger'

export type { NetworkInterfaceInfo }

const log = createLogger('listNetworkInterfaces')

const VIRTUAL_PATTERNS = [
    'vethernet',
    'docker',
    'virtualbox',
    'vmware',
    'hyper-v',
    'loopback',
    'wsl',
    'bluetooth',
    'tap-',
    'tun',
    'nordlynx',
    'wireguard',
    'zerotier',
    'tailscale',
]

function isVirtual(name: string): boolean {
    const lower = name.toLowerCase()
    return VIRTUAL_PATTERNS.some((p) => lower.includes(p))
}

function netmaskToPrefix(netmask: string): number {
    let prefix = 0
    for (const part of netmask.split('.')) {
        let n = Number(part)
        while (n > 0) {
            prefix += n & 1
            n >>>= 1
        }
    }
    return prefix
}

export function listNetworkInterfaces(): NetworkInterfaceInfo[] {
    try {
        const result: NetworkInterfaceInfo[] = []
        for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
            for (const addr of addrs ?? []) {
                if (addr.family !== 'IPv4' || addr.internal) continue

                const prefix = netmaskToPrefix(addr.netmask)
                const cidr = parseCidr(`${addr.address}/${prefix}`)
                if (!cidr) continue
                const size = 2 ** (32 - prefix)

                result.push({
                    name,
                    address: addr.address,
                    netmask: addr.netmask,
                    cidr: `${numberToIpv4(cidr.network)}/${prefix}`,
                    broadcast: numberToIpv4(cidr.network + size - 1),
                    mac: addr.mac,
                    isVirtual: isVirtual(name),
                    isApipa: addr.address.startsWith('169.254.'),
                    hostCount: getCidrHostCount(prefix),
                })
            }
        }
        log.debug(`Найдено сетевых интерфейсов: ${result.length}`)
        return result
    } catch (e) {
        log.error('Ошибка получения списка сетевых интерфейсов', e)
        return []
    }
}