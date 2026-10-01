import { SerialPort } from 'serialport'
import type { ComPortInfo } from '@core/models'
import { createLogger } from '@core/utils/logger'

export type { ComPortInfo }

const log = createLogger('listComPorts')

/**
 * Известные USB-CAN адаптеры с протоколом SLCAN (виртуальный COM-порт).
 * Список — подсказка для UI, а не ограничение: любой порт можно выбрать вручную.
 */
const SLCAN_ADAPTERS: Array<{ vendorId: string; productId: string; name: string }> = [
    { vendorId: '16d0', productId: '117e', name: 'CANable (SLCAN)' },
    { vendorId: '0403', productId: 'ffa8', name: 'Lawicel CANUSB' },
    { vendorId: '04d8', productId: '000a', name: 'USBtin' },
]

function detectCanAdapter(vendorId?: string, productId?: string, manufacturer?: string): string | undefined {
    const vid = vendorId?.toLowerCase()
    const pid = productId?.toLowerCase()
    const known = SLCAN_ADAPTERS.find((a) => a.vendorId === vid && a.productId === pid)
    if (known) return known.name
    if (manufacturer && /canable|usbtin|lawicel|slcan/i.test(manufacturer)) return manufacturer
    return undefined
}

export async function listComPorts(): Promise<ComPortInfo[]> {
    try {
        const ports = await SerialPort.list()
        const result: ComPortInfo[] = ports.map((p) => {
            const info: ComPortInfo = {
                path: p.path,
                manufacturer: p.manufacturer || undefined,
                serialNumber: p.serialNumber || undefined,
                vendorId: p.vendorId || undefined,
                productId: p.productId || undefined,
            }
            const can = detectCanAdapter(info.vendorId, info.productId, info.manufacturer)
            if (can) info.canAdapter = can
            return info
        })
        result.sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }))
        log.debug(`Найдено COM-портов: ${result.length}`)
        return result
    } catch (e) {
        log.error('Ошибка получения списка COM-портов', e)
        return []
    }
}