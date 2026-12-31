// =============================================================================
// РЕСУРСЫ КОМПЬЮТЕРА (общие для сервера и браузера)
// =============================================================================

/** Последовательный порт. */
export interface ComPortInfo {
    path: string
    manufacturer?: string
    serialNumber?: string
    vendorId?: string
    productId?: string
    /** Похоже на USB-CAN адаптер SLCAN: название адаптера. Определяется по VID/PID. */
    canAdapter?: string
    /** Порт держит линия открытого проекта (или проверка профиля): её название для списка. */
    busyBy?: string
}

/** Сетевой интерфейс с IPv4-адресом. */
export interface NetworkInterfaceInfo {
    /** Имя адаптера: "Ethernet", "Wi-Fi". */
    name: string
    /** Адрес компьютера в этой сети. */
    address: string
    netmask: string
    /** Подсеть: "192.168.1.0/24". */
    cidr: string
    /** Широковещательный адрес подсети (Who-Is в BACnet/IP). */
    broadcast: string
    mac: string
    isVirtual: boolean
    /** 169.254.x.x — адрес не получен. */
    isApipa: boolean
    /** Число адресов хостов (без адреса сети и широковещательного). */
    hostCount: number
}

/** Признаки адаптера, по которым его можно найти после смены имени порта. */
export interface PortFingerprint {
    serialNumber?: string
    vendorId?: string
    productId?: string
}

export function portFingerprintOf(port: ComPortInfo): PortFingerprint | undefined {
    if (!port.serialNumber && !(port.vendorId && port.productId)) return undefined
    return {
        ...(port.serialNumber ? { serialNumber: port.serialNumber } : {}),
        ...(port.vendorId ? { vendorId: port.vendorId } : {}),
        ...(port.productId ? { productId: port.productId } : {}),
    }
}

/** Совпадает ли порт с отпечатком: по серийному номеру, а без него — по VID и PID. */
export function matchesFingerprint(port: ComPortInfo, fp: PortFingerprint | undefined): boolean {
    if (!fp) return false
    if (fp.serialNumber) return port.serialNumber === fp.serialNumber
    if (fp.vendorId && fp.productId) {
        return (
            port.vendorId?.toLowerCase() === fp.vendorId.toLowerCase() &&
            port.productId?.toLowerCase() === fp.productId.toLowerCase()
        )
    }
    return false
}