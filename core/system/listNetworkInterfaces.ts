import os from 'node:os'
import { createLogger } from '@core/utils/logger'

const log = createLogger('listNetworkInterfaces')

// =============================================================================
// ТИПЫ
// =============================================================================

export interface NetworkInterfaceInfo {
    /** Имя адаптера: "Ethernet", "Wi-Fi", "vEthernet (WSL)". */
    name: string
    /** IPv4-адрес компьютера в этой сети: "192.168.1.42". */
    address: string
    /** Маска подсети: "255.255.255.0". */
    netmask: string
    /** Подсеть в CIDR-формате: "192.168.1.0/24". */
    cidr: string
    /** MAC-адрес адаптера: "00:1A:2B:3C:4D:5E". */
    mac: string
    /** Признак виртуального адаптера (Docker, VirtualBox, WSL и т.п.). */
    isVirtual: boolean
    /**
     * Признак APIPA-адреса (169.254.x.x).
     * Такие адреса назначаются автоматически, когда DHCP не отвечает.
     * Сканировать в этой подсети бессмысленно — там только сам адаптер.
     */
    isApipa: boolean
    /** Количество адресов в подсети (для оценки длительности сканирования). */
    addressCount: number
}

// =============================================================================
// ЭВРИСТИКА ВИРТУАЛЬНЫХ АДАПТЕРОВ
// =============================================================================

const VIRTUAL_INTERFACE_PATTERNS = [
    'veethernet',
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
]

function isVirtualInterface(name: string): boolean {
    const lower = name.toLowerCase()
    return VIRTUAL_INTERFACE_PATTERNS.some((pattern) => lower.includes(pattern))
}

function isApipaAddress(address: string): boolean {
    return address.startsWith('169.254.')
}

// =============================================================================
// РАБОТА С МАСКАМИ И CIDR
// =============================================================================

function countBits(n: number): number {
    let count = 0
    while (n) {
        count += n & 1
        n >>>= 1
    }
    return count
}

function netmaskToPrefix(netmask: string): number {
    const parts = netmask.split('.').map(Number)
    return parts.reduce((sum, part) => sum + countBits(part), 0)
}

function computeNetworkAddress(ip: string, netmask: string): string {
    const ipParts = ip.split('.').map(Number)
    const maskParts = netmask.split('.').map(Number)
    return ipParts.map((p, i) => p & maskParts[i]).join('.')
}

function buildCidr(ip: string, netmask: string): string {
    const network = computeNetworkAddress(ip, netmask)
    const prefix = netmaskToPrefix(netmask)
    return `${network}/${prefix}`
}

function countAddresses(prefix: number): number {
    return Math.pow(2, 32 - prefix)
}

// =============================================================================
// ОСНОВНАЯ ФУНКЦИЯ
// =============================================================================

/**
 * Возвращает список сетевых интерфейсов компьютера.
 *
 * Включает все IPv4-интерфейсы, в том числе виртуальные и APIPA.
 * Фильтрация и сортировка — задача UI.
 *
 * Поля `isVirtual` и `isApipa` помогают UI принять решение:
 *   - показать серым
 *   - переместить вниз
 *   - запретить выбор
 */
export function listNetworkInterfaces(): NetworkInterfaceInfo[] {
    try {
        const interfaces = os.networkInterfaces()
        const result: NetworkInterfaceInfo[] = []

        for (const [name, addrs] of Object.entries(interfaces)) {
            if (!addrs) continue

            for (const addr of addrs) {
                if (addr.family !== 'IPv4') continue
                if (addr.internal) continue

                const prefix = netmaskToPrefix(addr.netmask)
                const cidr = buildCidr(addr.address, addr.netmask)

                result.push({
                    name,
                    address: addr.address,
                    netmask: addr.netmask,
                    cidr,
                    mac: addr.mac,
                    isVirtual: isVirtualInterface(name),
                    isApipa: isApipaAddress(addr.address),
                    addressCount: countAddresses(prefix),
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