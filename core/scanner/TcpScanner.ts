import { ITransport, TcpTransport } from '@core/transport'
import { ModbusClient } from '@core/modbus'
import { identifyDevice, type IdentificationResult } from './DeviceIdentifier'
import { createLogger } from '@core/utils/logger'

const log = createLogger('TcpScanner')

// =============================================================================
// ТИПЫ
// =============================================================================

export interface TcpScanOptions {
    /** Подсеть в CIDR-формате: "192.168.1.0/24". */
    network: string
    /** Порт Modbus. По умолчанию 502. */
    port?: number
    /** Unit ID. По умолчанию 1. */
    unitId?: number
    /** Таймаут одного запроса, мс. По умолчанию 500. */
    timeout?: number
    /** Сколько IP проверять параллельно. По умолчанию 50. */
    concurrency?: number
}

export interface ScannedTcpDevice {
    ip: string
    unitId: number
    identification: IdentificationResult
}

export interface ScanProgress {
    total: number
    scanned: number
    found: number
    currentIp: string
}

export interface TcpScanCallbacks {
    onProgress?: (progress: ScanProgress) => void
    onFound?: (device: ScannedTcpDevice) => void
}

// =============================================================================
// СКАНЕР
// =============================================================================

export class TcpScanner {
    private readonly options: Required<TcpScanOptions>
    private cancelled = false

    constructor(options: TcpScanOptions) {
        this.options = {
            network: options.network,
            port: options.port ?? 502,
            unitId: options.unitId ?? 1,
            timeout: options.timeout ?? 500,
            concurrency: options.concurrency ?? 50,
        }
    }

    cancel(): void {
        this.cancelled = true
    }

    /**
     * Сканирование TCP-подсети.
     *
     * Алгоритм:
     *   1. Разворачиваем CIDR в список IP-адресов
     *   2. Идём по ним с ограничением concurrency (по умолчанию 50 параллельно)
     *   3. Для каждого IP: подключаемся, шлём ping-запрос
     *   4. Если ответил — идентифицируем
     */
    async scan(callbacks: TcpScanCallbacks = {}): Promise<ScannedTcpDevice[]> {
        this.cancelled = false

        const ips = expandCidr(this.options.network)
        const total = ips.length
        const found: ScannedTcpDevice[] = []
        let scanned = 0

        log.info(`Начало сканирования TCP: ${this.options.network} (${total} адресов)`)

        // Пул воркеров: обрабатываем по concurrency IP за раз
        const queue = [...ips]
        const workers: Promise<void>[] = []

        for (let i = 0; i < this.options.concurrency; i++) {
            workers.push(this.worker(queue, callbacks, () => {
                scanned++
                return { total, scanned, found: found.length }
            }, (d) => {
                found.push(d)
            }))
        }

        await Promise.all(workers)

        log.info(`Сканирование завершено: найдено ${found.length} устройств`)
        return found
    }

    /**
     * Воркер: берёт IP из очереди, проверяет, повторяет до опустошения очереди.
     */
    private async worker(
        queue: string[],
        callbacks: TcpScanCallbacks,
        onScanned: () => { total: number; scanned: number; found: number },
        onFound: (device: ScannedTcpDevice) => void
    ): Promise<void> {
        while (queue.length > 0 && !this.cancelled) {
            const ip = queue.shift()
            if (!ip) break

            const device = await this.checkIp(ip)

            if (device) {
                onFound(device)
                callbacks.onFound?.(device)
            }

            const stats = onScanned()
            callbacks.onProgress?.({
                ...stats,
                currentIp: ip,
            })
        }
    }

    /**
     * Проверяет один IP: подключается, шлёт ping, при успехе — идентифицирует.
     * Возвращает null, если устройства нет или произошла ошибка.
     */
    private async checkIp(ip: string): Promise<ScannedTcpDevice | null> {
        const transport = new TcpTransport({
            host: ip,
            port: this.options.port,
        })

        try {
            await transport.open()

            const client = new ModbusClient(transport, {
                slaveId: this.options.unitId,
                timeout: this.options.timeout,
                retries: 0,
                protocol: 'tcp',
            })

            // Ping
            try {
                await client.readHoldingRegisters(0, 1)
            } catch (e) {
                // Exception — устройство есть, но адрес 0 невалиден
                if ((e as Error).name === 'ModbusExceptionError') {
                    // Продолжаем, устройство существует
                } else {
                    // Таймаут или другая ошибка — устройства нет
                    await transport.close()
                    return null
                }
            }

            // Идентификация
            const identification = await identifyDevice(client, {
                swapBytes: false,
                swapWords: false,
            })

            await transport.close()

            return {
                ip,
                unitId: this.options.unitId,
                identification,
            }
        } catch {
            // Ошибка подключения — устройства нет
            try {
                await transport.close()
            } catch {
                // игнорируем
            }
            return null
        }
    }
}

// =============================================================================
// CIDR
// =============================================================================

/**
 * Разворачивает CIDR в список IP-адресов.
 * Возвращает только «host»-адреса (без network и broadcast).
 */
function expandCidr(cidr: string): string[] {
    const [baseIp, prefixStr] = cidr.split('/')
    if (!baseIp || !prefixStr) {
        throw new Error(`Некорректный CIDR: "${cidr}"`)
    }

    const prefix = parseInt(prefixStr, 10)
    if (isNaN(prefix) || prefix < 0 || prefix > 32) {
        throw new Error(`Некорректная маска в CIDR: "${prefixStr}"`)
    }

    const parts = baseIp.split('.').map((s) => parseInt(s, 10))
    if (parts.length !== 4 || parts.some((p) => isNaN(p) || p < 0 || p > 255)) {
        throw new Error(`Некорректный IP в CIDR: "${baseIp}"`)
    }

    const baseNum = (parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]
    const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0
    const networkStart = (baseNum & mask) >>> 0
    const broadcast = (networkStart | (~mask >>> 0)) >>> 0

    const ips: string[] = []

    // Исключаем network и broadcast адреса (если подсеть не /31 или /32)
    if (prefix < 31) {
        for (let ip = networkStart + 1; ip < broadcast; ip++) {
            ips.push(numToIp(ip))
        }
    } else {
        // /31 или /32 — используем все адреса
        for (let ip = networkStart; ip <= broadcast; ip++) {
            ips.push(numToIp(ip))
        }
    }

    return ips
}

function numToIp(num: number): string {
    return [
        (num >>> 24) & 0xff,
        (num >>> 16) & 0xff,
        (num >>> 8) & 0xff,
        num & 0xff,
    ].join('.')
}