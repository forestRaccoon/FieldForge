import net from 'node:net'
import { ITransport } from './ITransport'
import { createLogger } from '@core/utils/logger'

const log = createLogger('TcpTransport')

// =============================================================================
// ТИПЫ
// =============================================================================

export interface TcpTransportOptions {
    host: string
    port: number
    /**
     * Таймаут установления TCP-соединения, мс.
     * По умолчанию 3000 мс — стандарт для Modbus-устройств.
     * Для сканирования подсети ставим меньше (например, 500 мс) —
     * недоступные IP отваливаются быстрее, скан идёт шустрее.
     */
    connectTimeout?: number
}

const DEFAULT_CONNECT_TIMEOUT = 3000

// =============================================================================
// РЕАЛИЗАЦИЯ
// =============================================================================

export class TcpTransport implements ITransport {
    private socket: net.Socket | null = null
    private readonly options: TcpTransportOptions
    private readonly connectTimeout: number

    /**
     * Буфер для накопления ответа. TCP-сокет может отдавать данные чанками,
     * а Modbus-ответ — единый фрейм. Собираем всё, что пришло, потом отдаём.
     */
    private readBuffer: Buffer[] = []

    /** Текущий обработчик ответа. Устанавливается на время send(). */
    private currentResolve: ((buf: Buffer) => void) | null = null

    constructor(options: TcpTransportOptions) {
        this.options = options
        this.connectTimeout = options.connectTimeout ?? DEFAULT_CONNECT_TIMEOUT
    }

    // ===========================================================================
    // УПРАВЛЕНИЕ СОЕДИНЕНИЕМ
    // ===========================================================================

    async open(): Promise<void> {
        if (this.socket && !this.socket.destroyed) return

        return new Promise((resolve, reject) => {
            const socket = new net.Socket()

            let settled = false

            // Единый обработчик ошибок/таймаута — чтобы reject случился ровно один раз
            const fail = (err: Error) => {
                if (settled) return
                settled = true
                socket.removeAllListeners()
                socket.destroy()
                reject(err)
            }

            // Таймаут попытки подключения.
            // Windows без этого может держать попытку до 20+ секунд.
            socket.setTimeout(this.connectTimeout)

            socket.once('timeout', () => {
                fail(
                    new Error(
                        `Таймаут подключения к ${this.options.host}:${this.options.port} (${this.connectTimeout} мс)`
                    )
                )
            })

            socket.once('error', (err) => {
                fail(
                    new Error(
                        `Не удалось подключиться к ${this.options.host}:${this.options.port}: ${err.message}`
                    )
                )
            })

            socket.connect(this.options.port, this.options.host, () => {
                if (settled) return
                settled = true

                // После подключения снимаем таймаут — дальше работаем без него,
                // таймауты на конкретный запрос выставляются в send()
                socket.setTimeout(0)
                socket.removeListener('timeout', () => {})

                this.socket = socket

                // Отключаем алгоритм Нейгла — Modbus-запросы маленькие,
                // буферизация TCP тут только вредит (задержки до 200 мс)
                socket.setNoDelay(true)

                socket.on('data', (chunk: Buffer) => {
                    this.readBuffer.push(chunk)
                    this.tryResolve()
                })

                socket.on('error', (err) => {
                    log.error(`Ошибка сокета ${this.describe()}: ${err.message}`)
                })

                socket.on('close', () => {
                    log.debug(`Соединение закрыто: ${this.describe()}`)
                })

                log.debug(`Соединение установлено: ${this.describe()}`)
                resolve()
            })
        })
    }

    async close(): Promise<void> {
        if (!this.socket || this.socket.destroyed) {
            this.socket = null
            return
        }

        return new Promise((resolve) => {
            const socket = this.socket!
            this.socket = null
            this.readBuffer = []
            this.currentResolve = null

            socket.removeAllListeners('data')
            socket.removeAllListeners('error')
            socket.removeAllListeners('close')

            socket.end(() => {
                socket.destroy()
                resolve()
            })
        })
    }

    isOpen(): boolean {
        return this.socket !== null && !this.socket.destroyed
    }

    // ===========================================================================
    // ОТПРАВКА И ПРИЁМ
    // ===========================================================================

    async send(data: Buffer, timeoutMs: number): Promise<Buffer> {
        if (!this.socket || this.socket.destroyed) {
            throw new Error('Соединение не открыто')
        }

        // Сбрасываем буфер — предыдущий ответ нам не нужен
        this.readBuffer = []

        return new Promise<Buffer>((resolve, reject) => {
            const socket = this.socket!

            let settled = false

            const timer = setTimeout(() => {
                if (settled) return
                settled = true
                this.currentResolve = null
                reject(new Error(`Таймаут ожидания ответа (${timeoutMs} мс)`))
            }, timeoutMs)

            // Устанавливаем обработчик — вызовется из socket.on('data')
            this.currentResolve = (buf: Buffer) => {
                if (settled) return
                settled = true
                clearTimeout(timer)
                this.currentResolve = null
                resolve(buf)
            }

            socket.write(data, (err) => {
                if (err && !settled) {
                    settled = true
                    clearTimeout(timer)
                    this.currentResolve = null
                    reject(new Error(`Ошибка записи в сокет: ${err.message}`))
                }
            })
        })
    }

    describe(): string {
        return `tcp://${this.options.host}:${this.options.port}`
    }

    // ===========================================================================
    // ВНУТРЕННЕЕ
    // ===========================================================================

    /**
     * Отдаёт накопленный ответ, как только пришёл хотя бы один чанк.
     *
     * Для Modbus TCP это работает корректно: MBAP-заголовок содержит длину,
     * и ModbusClient сможет определить, полный ли ответ. Транспорт об этом
     * не думает — просто отдаёт то, что есть.
     */
    private tryResolve(): void {
        if (!this.currentResolve) return
        if (this.readBuffer.length === 0) return

        const combined = Buffer.concat(this.readBuffer)
        this.readBuffer = []
        this.currentResolve(combined)
    }
}