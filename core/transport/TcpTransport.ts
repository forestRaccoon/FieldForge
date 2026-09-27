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
}

// =============================================================================
// РЕАЛИЗАЦИЯ
// =============================================================================

export class TcpTransport implements ITransport {
    private socket: net.Socket | null = null
    private readonly options: TcpTransportOptions

    /** Накопленный ответ. Аналогично SerialTransport. */
    private readBuffer: Buffer[] = []

    /** Текущий обработчик ответа. */
    private currentResolve: ((buf: Buffer) => void) | null = null

    constructor(options: TcpTransportOptions) {
        this.options = options
    }

    // ===========================================================================
    // УПРАВЛЕНИЕ СОЕДИНЕНИЕМ
    // ===========================================================================

    async open(): Promise<void> {
        if (this.socket && !this.socket.destroyed) return

        return new Promise((resolve, reject) => {
            const socket = new net.Socket()

            const onError = (err: Error) => {
                socket.removeAllListeners()
                reject(new Error(`Не удалось подключиться к ${this.options.host}:${this.options.port}: ${err.message}`))
            }

            socket.once('error', onError)

            socket.connect(this.options.port, this.options.host, () => {
                socket.removeListener('error', onError)
                this.socket = socket
                socket.setNoDelay(true)

                socket.on('data', (chunk: Buffer) => {
                    this.readBuffer.push(chunk)
                    this.tryResolve()
                })

                socket.on('error', (err) => {
                    log.error(`Ошибка сокета ${this.describe()}`, err)
                })

                socket.on('close', () => {
                    log.info(`Соединение закрыто: ${this.describe()}`)
                })

                log.info(`Соединение установлено: ${this.describe()}`)
                resolve()
            })
        })
    }

    async close(): Promise<void> {
        if (!this.socket || this.socket.destroyed) return

        return new Promise((resolve) => {
            this.socket!.end(() => {
                this.socket = null
                this.readBuffer = []
                this.currentResolve = null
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

        // Сбрасываем буфер
        this.readBuffer = []

        return new Promise<Buffer>((resolve, reject) => {
            const timer = setTimeout(() => {
                this.currentResolve = null
                reject(new Error(`Таймаут ожидания ответа (${timeoutMs} мс)`))
            }, timeoutMs)

            this.currentResolve = (buf: Buffer) => {
                clearTimeout(timer)
                this.currentResolve = null
                resolve(buf)
            }

            this.socket!.write(data, (err) => {
                if (err) {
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
     * Для Modbus TCP это работает корректно, потому что MBAP-заголовок содержит
     * длину, и modbus-serial / наш клиент сможет определить, полный ли ответ.
     * Но транспорт об этом не думает — просто отдаёт то, что есть.
     */
    private tryResolve(): void {
        if (!this.currentResolve) return
        if (this.readBuffer.length === 0) return

        const combined = Buffer.concat(this.readBuffer)
        this.readBuffer = []
        this.currentResolve(combined)
    }
}