import { SerialPort } from 'serialport'
import { createLogger } from '@core/utils/logger'

const log = createLogger('listComPorts')

// =============================================================================
// ТИПЫ
// =============================================================================

export interface ComPortInfo {
    /** Системное имя порта: "COM3", "/dev/ttyUSB0", "/dev/tty.usbserial-1420". */
    path: string
    /** Производитель USB-переходника: "FTDI", "Prolific", "Silicon Labs". */
    manufacturer?: string
    /** Серийный номер переходника — стабильный идентификатор. */
    serialNumber?: string
    /** USB Vendor ID в hex-формате: "0403". */
    vendorId?: string
    /** USB Product ID в hex-формате: "6001". */
    productId?: string
}

// =============================================================================
// ОСНОВНАЯ ФУНКЦИЯ
// =============================================================================

/**
 * Возвращает список доступных COM-портов в системе.
 *
 * Поля manufacturer, serialNumber, vendorId, productId могут отсутствовать —
 * это зависит от драйвера и ОС. Встроенные порты (COM1 на материнской плате)
 * обычно не имеют этих полей. USB-переходники их предоставляют.
 *
 * Ошибки не бросаются — при сбое возвращается пустой массив и пишется warning
 * в лог. Отсутствие портов не критично для работы приложения.
 */
export async function listComPorts(): Promise<ComPortInfo[]> {
    try {
        const ports = await SerialPort.list()

        const normalized: ComPortInfo[] = ports.map((p) => ({
            path: p.path,
            manufacturer: p.manufacturer || undefined,
            serialNumber: p.serialNumber || undefined,
            vendorId: p.vendorId || undefined,
            productId: p.productId || undefined,
        }))

        log.debug(`Найдено COM-портов: ${normalized.length}`)
        return normalized
    } catch (e) {
        log.error('Ошибка получения списка COM-портов', e)
        return []
    }
}