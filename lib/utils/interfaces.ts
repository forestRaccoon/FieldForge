import type { NetworkInterfaceInfo } from '@core/models'
import type { Translate } from '@/messages'

export type { NetworkInterfaceInfo }

/** Чем меньше — тем выше в списке: обычные → виртуальные → не настроенные (APIPA). */
export function getInterfaceWeight(iface: NetworkInterfaceInfo): number {
    if (iface.isApipa) return 2
    if (iface.isVirtual) return 1
    return 0
}

export function sortInterfaces(interfaces: NetworkInterfaceInfo[]): NetworkInterfaceInfo[] {
    return [...interfaces].sort((a, b) => {
        const wa = getInterfaceWeight(a)
        const wb = getInterfaceWeight(b)
        if (wa !== wb) return wa - wb
        return a.name.localeCompare(b.name) || a.address.localeCompare(b.address)
    })
}

/** Уникальный ключ: у одного адаптера может быть несколько IPv4-адресов. */
export function getInterfaceKey(iface: NetworkInterfaceInfo): string {
    return `${iface.name}|${iface.address}`
}

export function formatInterfaceLabel(iface: NetworkInterfaceInfo, t: Translate): string {
    const base = `${iface.name} — ${iface.address} (${iface.cidr})`
    if (iface.isApipa) return `${base} · ${t('interface.notConfigured')}`
    if (iface.isVirtual) return `${base} · ${t('interface.virtual')}`
    return base
}