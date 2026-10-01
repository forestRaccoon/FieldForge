import { SerialPort } from 'serialport'
import type { Parity } from '@core/models'
import { Listeners } from '@core/utils/listeners'
import { createLogger } from '@core/utils/logger'
import { LinkError } from './errors'
import type { ByteLink } from './types'

const log = createLogger('SerialLink')

export interface SerialLinkOptions {
    path: string
    baudRate: number
    dataBits: 7 | 8
    parity: Parity
    stopBits: 1 | 2
}

export class SerialLink implements ByteLink {
    private port: SerialPort | null = null
    private opening: Promise<void> | null = null
    /** Порт, который закрываем мы сами — его событие close не считается обрывом. */
    private closingPort: SerialPort | null = null

    private readonly dataListeners = new Listeners<Uint8Array>()
    private readonly closeListeners = new Listeners<LinkError>()

    constructor(readonly options: SerialLinkOptions) {}

    open(): Promise<void> {
        if (this.port?.isOpen) return Promise.resolve()
        if (!this.opening) {
            this.opening = this.doOpen().finally(() => {
                this.opening = null
            })
        }
        return this.opening
    }

    private doOpen(): Promise<void> {
        const o = this.options
        return new Promise<void>((resolve, reject) => {
            const port = new SerialPort({
                path: o.path,
                baudRate: o.baudRate,
                dataBits: o.dataBits,
                parity: o.parity,
                stopBits: o.stopBits,
                autoOpen: false,
            })

            port.open((err) => {
                if (err) {
                    reject(new LinkError('open-failed', `Не удалось открыть порт ${o.path}: ${err.message}`))
                    return
                }

                port.on('data', (chunk: Buffer) => this.dataListeners.emit(chunk))
                port.on('error', (e: Error) => log.warn(`Ошибка порта ${o.path}: ${e.message}`))
                port.on('close', (e?: Error | null) => {
                    if (this.port === port) this.port = null
                    port.removeAllListeners()
                    if (this.closingPort !== port) {
                        const message = `Порт ${o.path} закрыт${e ? `: ${e.message}` : ''}`
                        log.warn(message)
                        this.closeListeners.emit(new LinkError('lost', message))
                    }
                })

                this.port = port
                log.info(`Порт открыт: ${this.describe()}`)
                resolve()
            })
        })
    }

    async close(): Promise<void> {
        if (this.opening) await this.opening.catch(() => undefined)
        const port = this.port
        if (!port) return

        this.closingPort = port
        this.port = null

        await new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, 2000)
            port.close(() => {
                clearTimeout(timer)
                resolve()
            })
        })
        log.info(`Порт закрыт: ${this.options.path}`)
    }

    isOpen(): boolean {
        return this.port?.isOpen === true
    }

    write(data: Uint8Array): Promise<void> {
        const port = this.port
        if (!port?.isOpen) {
            return Promise.reject(new LinkError('not-open', `Порт ${this.options.path} не открыт`))
        }
        return new Promise<void>((resolve, reject) => {
            port.write(Buffer.from(data.buffer, data.byteOffset, data.byteLength), (err) => {
                if (err) reject(new LinkError('write-failed', `Ошибка записи в ${this.options.path}: ${err.message}`))
            })
            port.drain((err) => {
                if (err) reject(new LinkError('write-failed', `Ошибка записи в ${this.options.path}: ${err.message}`))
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
        const o = this.options
        const parity = o.parity === 'none' ? 'N' : o.parity === 'even' ? 'E' : 'O'
        return `${o.path} @ ${o.baudRate} ${o.dataBits}${parity}${o.stopBits}`
    }
}