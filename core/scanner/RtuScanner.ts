import { ITransport } from '@core/transport'
import { ModbusClient } from '@core/modbus'
import { identifyDevice, type IdentificationResult } from './DeviceIdentifier'
import { createLogger } from '@core/utils/logger'

const log = createLogger('RtuScanner')

// =============================================================================
// ТИПЫ
// =============================================================================

export interface RtuScanOptions {
    /** Диапазон slaveId. По умолчанию 1–247. */
    slaveIdRange?: [number, number]
    /** Таймаут одного запроса, мс. По умолчанию 500. */
    timeout?: number
    /** Количество повторов. По умолчанию 0 (скан — быстрая операция). */
    retries?: number
    /** Период связи — передаётся в ModbusClient. */
    protocol: 'rtu'
}

export interface ScannedDevice {
    slaveId: number
    identification: IdentificationResult
}

export interface ScanProgress {
    /** Всего адресов для проверки. */
    total: number
    /** Уже проверено. */
    scanned: number
    /** Найдено устройств. */
    found: number
    /** Текущий адрес. */
    currentSlaveId: number
}

export interface RtuScanCallbacks {
    onProgress?: (progress: ScanProgress) => void
    onFound?: (device: ScannedDevice) => void
}

// =============================================================================
// СКАНЕР
// =============================================================================

/**
 * Сканирование RTU-шины: перебор slaveId, поиск отвечающих устройств.
 *
 * Для каждого slaveId:
 *   1. Пробуем прочитать 1 holding-регистр по адресу 0 (или любой безопасный)
 *   2. Если устройство ответило — оно существует, запускаем идентификацию
 *   3. Если таймаут или exception — устройства нет, идём дальше
 *
 * Сканирование последовательное — на одной шине нельзя параллелить.
 */
export class RtuScanner {
    private readonly transport: ITransport
    private readonly options: Required<RtuScanOptions>
    private cancelled = false

    constructor(transport: ITransport, options: RtuScanOptions) {
        this.transport = transport
        this.options = {
            slaveIdRange: options.slaveIdRange ?? [1, 247],
            timeout: options.timeout ?? 500,
            retries: options.retries ?? 0,
            protocol: 'rtu',
        }
    }

    /**
     * Отменяет текущее сканирование.
     * Цикл проверит флаг перед следующим запросом и прервётся.
     */
    cancel(): void {
        this.cancelled = true
    }

    /**
     * Запускает сканирование.
     * Возвращает список найденных устройств.
     * Если сканирование было отменено — возвращает то, что успело найти.
     */
    async scan(callbacks: RtuScanCallbacks = {}): Promise<ScannedDevice[]> {
        this.cancelled = false

        const [from, to] = this.options.slaveIdRange
        const total = to - from + 1
        const found: ScannedDevice[] = []
        let scanned = 0

        // Убеждаемся, что транспорт открыт
        if (!this.transport.isOpen()) {
            await this.transport.open()
        }

        log.info(`Начало сканирования RTU: slaveId ${from}–${to}`)

        for (let slaveId = from; slaveId <= to; slaveId++) {
            if (this.cancelled) {
                log.info(`Сканирование отменено на slaveId=${slaveId}`)
                break
            }

            const client = new ModbusClient(this.transport, {
                slaveId,
                timeout: this.options.timeout,
                retries: this.options.retries,
                protocol: 'rtu',
            })

            const exists = await this.pingSlave(client, slaveId)

            if (exists) {
                log.info(`Найден slaveId=${slaveId}, идентификация...`)

                const identification = await identifyDevice(client, {
                    swapBytes: false,
                    swapWords: false,
                })

                const device: ScannedDevice = { slaveId, identification }
                found.push(device)

                callbacks.onFound?.(device)
            }

            scanned++
            callbacks.onProgress?.({
                total,
                scanned,
                found: found.length,
                currentSlaveId: slaveId,
            })
        }

        log.info(`Сканирование завершено: найдено ${found.length} устройств`)
        return found
    }

    /**
     * Проверяет, отвечает ли устройство на slaveId.
     *
     * Читаем 1 holding-регистр по адресу 0. Если ответ пришёл — устройство есть.
     * Исключение Modbus (например, illegal address) тоже считается «устройство есть» —
     * главное, что оно ответило.
     */
    private async pingSlave(client: ModbusClient, slaveId: number): Promise<boolean> {
        try {
            await client.readHoldingRegisters(0, 1)
            return true
        } catch (e) {
            // Любая ошибка Modbus (exception) означает, что устройство ответило
            const errorName = (e as Error).name
            if (errorName === 'ModbusExceptionError') {
                return true
            }

            // Таймаут или другая ошибка — устройства нет
            log.debug(`slaveId=${slaveId} не отвечает: ${(e as Error).message}`)
            return false
        }
    }
}