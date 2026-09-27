import type { NetworkInterfaceInfo } from '@core/system'
import type { TranslationKey } from '@/messages'

// Реэкспорт типа для удобства
export type { NetworkInterfaceInfo }

/**
 * Вес интерфейса для сортировки: чем меньше — тем выше в списке.
 * Порядок: обычные (0) → виртуальные (1) → APIPA (2).
 */
export function getInterfaceWeight(iface: NetworkInterfaceInfo): number {
    if (iface.isApipa) return 2
    if (iface.isVirtual) return 1
    return 0
}

/**
 * Сортирует интерфейсы: рабочие сверху, проблемные снизу.
 */
export function sortInterfaces(
    interfaces: NetworkInterfaceInfo[]
): NetworkInterfaceInfo[] {
    return [...interfaces].sort((a, b) => {
        const wa = getInterfaceWeight(a)
        const wb = getInterfaceWeight(b)
        if (wa !== wb) return wa - wb
        return a.name.localeCompare(b.name)
    })
}

/**
 * Формирует читаемую подпись интерфейса.
 * Добавляет пометку в конце, если интерфейс виртуальный или не настроен.
 */
export function formatInterfaceLabel(
    iface: NetworkInterfaceInfo,
    t: (key: TranslationKey) => string
): string {
    const base = `${iface.name} — ${iface.address} (${iface.cidr})`
    if (iface.isApipa) return `${base} · ${t('interface.notConfigured')}`
    if (iface.isVirtual) return `${base} · ${t('interface.virtual')}`
    return base
}