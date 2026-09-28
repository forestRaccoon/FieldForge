import { TcpTransport } from '@core/transport'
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
    /** Сколько IP проверять параллельно. По умолчанию 20. */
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
            concurrency: options.concurrency ?? 20,
        }
    }

    cancel(): void {
        this.cancelled = true
    }

    /**
     * Сканирование TCP-подсети.
     *
     * Счётчики:
     *   - total    — фиксированный: длина списка IP в подсети
     *   - scanned  — увеличивается один раз при завершении проверки IP
     *   - found    — увеличивается при обнаружении устройства
     *
     * Прогресс отправляется дважды на каждый IP:
     *   - перед проверкой (для показа текущего IP в UI)
     *   - после проверки (для инкремента scanned)
     */
    async scan(callbacks: TcpScanCallbacks = {}): Promise<ScannedTcpDevice[]> {
        this.cancelled = false

        const ips = expandCidr(this.options.network)
        const total = ips.length
        const found: ScannedTcpDevice[] = []

        log.info(
            `Начало сканирования TCP: ${this.options.network} (${total} адресов), concurrency ${this.options.concurrency}`
        )

        // Общий счётчик проверенных IP
        let scanned = 0

        // Общая очередь — все воркеры берут из неё IP
        const queue = [...ips]

        const worker = async (): Promise<void> => {
            while (queue.length > 0 && !this.cancelled) {
                const ip = queue.shift()
                if (!ip) break

                // Сразу показываем, какой IP сейчас в работе
                callbacks.onProgress?.({
                    total,
                    scanned,
                    found: found.length,
                    currentIp: ip,
                })

                const device = await this.checkIp(ip)

                if (device) {
                    found.push(device)
                    callbacks.onFound?.(device)
                }

                // Один инкремент на IP
                scanned++

                // Отчёт о завершении проверки
                callbacks.onProgress?.({
                    total,
                    scanned,
                    found: found.length,
                    currentIp: ip,
                })
            }
        }

        // Запускаем пул воркеров
        const workers: Promise<void>[] = []
        const workerCount = Math.min(this.options.concurrency, ips.length)
        for (let i = 0; i < workerCount; i++) {
            workers.push(worker())
        }

        await Promise.all(workers)

        log.info(`Сканирование завершено: найдено ${found.length} устройств`)
        return found
    }

    /**
     * Проверяет один IP: подключается, шлёт ping, при успехе — идентифицирует.
     */
    private async checkIp(ip: string): Promise<ScannedTcpDevice | null> {
        const transport = new TcpTransport({
            host: ip,
            port: this.options.port,
            connectTimeout: this.options.timeout,
        })

        // ===========================================================================
        // ШАГ 1: TCP connect
        // ===========================================================================

        log.debug(`${ip}: начинаю TCP connect (${this.options.timeout} мс)`)
        const connectStart = Date.now()

        try {
            await transport.open()
            log.debug(`${ip}: TCP connect OK за ${Date.now() - connectStart} мс`)
        } catch (e) {
            log.warn(
                `${ip}: TCP connect FAILED за ${Date.now() - connectStart} мс — ${(e as Error).message}`
            )
            return null
        }

        const client = new ModbusClient(transport, {
            slaveId: this.options.unitId,
            timeout: this.options.timeout,
            retries: 0,
            protocol: 'tcp',
        })

        // ===========================================================================
        // ШАГ 2: Modbus ping (FC 0x03, читаем 1 holding-регистр по адресу 0)
        // ===========================================================================

        log.debug(`${ip}: отправляю Modbus ping (FC 0x03, unitId=${this.options.unitId})`)
        const pingStart = Date.now()

        try {
            const regs = await client.readHoldingRegisters(0, 1)
            log.debug(
                `${ip}: Modbus ping OK за ${Date.now() - pingStart} мс, значение регистра 0 = ${regs[0]}`
            )
        } catch (e) {
            const elapsed = Date.now() - pingStart
            if ((e as Error).name === 'ModbusExceptionError') {
                // Устройство ответило exception — оно существует
                log.debug(
                    `${ip}: Modbus ответил exception за ${elapsed} мс — устройство есть`
                )
            } else {
                // Таймаут или другая ошибка Modbus
                log.warn(
                    `${ip}:${this.options.port} — Modbus не ответил за ${elapsed} мс: ${(e as Error).message}`
                )
                await transport.close().catch(() => {})
                return null
            }
        }

        // ===========================================================================
        // ШАГ 3: Идентификация
        // ===========================================================================

        log.debug(`${ip}: начинаю идентификацию`)

        try {
            const identification = await identifyDevice(client, {
                swapBytes: false,
                swapWords: false,
            })

            log.debug(`${ip}: идентификация завершена, method=${identification.method}`)

            await transport.close().catch(() => {})

            return {
                ip,
                unitId: this.options.unitId,
                identification,
            }
        } catch (e) {
            log.warn(`${ip}: ошибка идентификации — ${(e as Error).message}`)
            await transport.close().catch(() => {})
            return null
        }
    }
}

// =============================================================================
// CIDR
// =============================================================================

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

    if (prefix < 31) {
        for (let ip = networkStart + 1; ip < broadcast; ip++) {
            ips.push(numToIp(ip))
        }
    } else {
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