import net from 'node:net'
import { Listeners } from '@core/utils/listeners'
import { createLogger } from '@core/utils/logger'
import { LinkError } from './errors'
import type { ByteLink } from './types'

const log = createLogger('TcpLink')

export interface TcpLinkOptions {
    host: string
    port: number
    /** Таймаут установления соединения, мс. */
    connectTimeout: number
}

export class TcpLink implements ByteLink {
    private socket: net.Socket | null = null
    private opening: Promise<void> | null = null
    private closingSocket: net.Socket | null = null

    private readonly dataListeners = new Listeners<Uint8Array>()
    private readonly closeListeners = new Listeners<LinkError>()

    constructor(readonly options: TcpLinkOptions) {}

    open(): Promise<void> {
        if (this.isOpen()) return Promise.resolve()
        if (!this.opening) {
            this.opening = this.doOpen().finally(() => {
                this.opening = null
            })
        }
        return this.opening
    }

    private doOpen(): Promise<void> {
        const { host, port, connectTimeout } = this.options

        return new Promise<void>((resolve, reject) => {
            const socket = new net.Socket()
            let settled = false

            const fail = (message: string) => {
                if (settled) return
                settled = true
                clearTimeout(timer)
                socket.removeAllListeners()
                socket.destroy()
                reject(new LinkError('open-failed', message))
            }

            const timer = setTimeout(
                () => fail(`Таймаут подключения к ${host}:${port} (${connectTimeout} мс)`),
                connectTimeout
            )

            socket.once('error', (e: Error) => fail(`Не удалось подключиться к ${host}:${port}: ${e.message}`))

            socket.connect(port, host, () => {
                if (settled) return
                settled = true
                clearTimeout(timer)
                socket.removeAllListeners('error')

                // Запросы маленькие — Нейгл только добавляет задержку
                socket.setNoDelay(true)
                // Обрыв без FIN (выдернули кабель) обнаружится без ожидания запроса
                socket.setKeepAlive(true, 5000)

                let lastError: Error | null = null
                socket.on('data', (chunk: Buffer) => this.dataListeners.emit(chunk))
                socket.on('error', (e: Error) => {
                    lastError = e
                    log.debug(`Ошибка сокета ${host}:${port}: ${e.message}`)
                })
                socket.on('close', () => {
                    if (this.socket === socket) this.socket = null
                    socket.removeAllListeners()
                    if (this.closingSocket !== socket) {
                        const reason = lastError ? `: ${lastError.message}` : ''
                        this.closeListeners.emit(new LinkError('lost', `Соединение с ${host}:${port} разорвано${reason}`))
                    }
                })

                this.socket = socket
                log.debug(`Соединение установлено: ${this.describe()}`)
                resolve()
            })
        })
    }

    async close(): Promise<void> {
        if (this.opening) await this.opening.catch(() => undefined)
        const socket = this.socket
        if (!socket) return

        this.closingSocket = socket
        this.socket = null

        await new Promise<void>((resolve) => {
            // end() может не завершиться, если удалённая сторона молчит
            const timer = setTimeout(() => {
                socket.destroy()
                resolve()
            }, 1000)
            socket.once('close', () => {
                clearTimeout(timer)
                resolve()
            })
            socket.end()
        })
    }

    isOpen(): boolean {
        return this.socket !== null && !this.socket.destroyed
    }

    write(data: Uint8Array): Promise<void> {
        const socket = this.socket
        if (!socket || socket.destroyed) {
            return Promise.reject(new LinkError('not-open', `Нет соединения с ${this.options.host}:${this.options.port}`))
        }
        return new Promise<void>((resolve, reject) => {
            socket.write(data, (err) => {
                if (err) reject(new LinkError('write-failed', `Ошибка записи в сокет: ${err.message}`))
                else resolve()
            })
        })
    }

    onData(listener: (chunk: Uint8Array) => void): () => void {
        return this.dataListeners.add(listener)
    }

    onClose(listener: (error: LinkError) => void): () => void {
        return this.closeListeners.add(listener)
    }

    describe(): string {
        return `tcp://${this.options.host}:${this.options.port}`
    }
}