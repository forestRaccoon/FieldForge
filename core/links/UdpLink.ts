import dgram from 'node:dgram'
import { Listeners } from '@core/utils/listeners'
import { createLogger } from '@core/utils/logger'
import { LinkError } from './errors'
import type { DatagramEndpoint, DatagramLink } from './types'

const log = createLogger('UdpLink')

/**
 * Порты, которые процесс держит только за собой (сервер BACnet стенда). Windows дал бы другому сокету процесса
 * привязаться к такому порту с SO_REUSEADDR, и адресные датаграммы сервера уходили бы ему — такие привязки не даём.
 */
const exclusivePorts = new Set<number>()

export interface UdpLinkOptions {
    localPort: number
    /** Адрес интерфейса; по умолчанию все интерфейсы. */
    localAddress?: string
    broadcast?: boolean
    /** Порт только наш (сервер): занят другой программой — ошибка открытия, а не делёж входящих. */
    exclusive?: boolean
}

interface Message {
    data: Uint8Array
    from: DatagramEndpoint
}

export class UdpLink implements DatagramLink {
    private socket: dgram.Socket | null = null
    private opening: Promise<void> | null = null
    private closingSocket: dgram.Socket | null = null
    private readonly messageListeners = new Listeners<Message>()
    private readonly closeListeners = new Listeners<LinkError>()

    constructor(readonly options: UdpLinkOptions) {}

    open(): Promise<void> {
        if (this.socket) return Promise.resolve()
        if (!this.opening) {
            this.opening = this.doOpen().finally(() => {
                this.opening = null
            })
        }
        return this.opening
    }

    private doOpen(): Promise<void> {
        const o = this.options
        if (!o.exclusive && exclusivePorts.has(o.localPort)) {
            return Promise.reject(new LinkError('open-failed', `UDP-порт ${o.localPort} занят сервером BACnet стенда`))
        }
        return new Promise<void>((resolve, reject) => {
            const socket = dgram.createSocket({ type: 'udp4', reuseAddr: !o.exclusive })
            const onError = (e: Error) => {
                socket.close()
                reject(new LinkError('open-failed', `Не удалось открыть UDP-порт ${o.localPort}: ${e.message}`))
            }
            socket.once('error', onError)
            socket.bind(o.localPort, o.localAddress, () => {
                socket.removeListener('error', onError)
                if (o.broadcast) socket.setBroadcast(true)
                socket.on('message', (msg: Buffer, rinfo) =>
                    this.messageListeners.emit({ data: msg, from: { host: rinfo.address, port: rinfo.port } })
                )
                socket.on('error', (e: Error) => log.warn(`Ошибка UDP ${this.describe()}: ${e.message}`))
                if (o.exclusive) exclusivePorts.add(o.localPort)
                socket.on('close', () => {
                    if (o.exclusive) exclusivePorts.delete(o.localPort)
                    if (this.socket === socket) this.socket = null
                    if (this.closingSocket !== socket) {
                        this.closeListeners.emit(new LinkError('lost', `UDP-порт ${o.localPort} закрыт`))
                    }
                })
                this.socket = socket
                log.info(`UDP открыт: ${this.describe()}`)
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
        await new Promise<void>((resolve) => socket.close(() => resolve()))
    }

    isOpen(): boolean {
        return this.socket !== null
    }

    send(data: Uint8Array, to: DatagramEndpoint): Promise<void> {
        const socket = this.socket
        if (!socket) return Promise.reject(new LinkError('not-open', 'UDP-порт не открыт'))
        return new Promise<void>((resolve, reject) => {
            socket.send(data, to.port, to.host, (err) => {
                if (err) reject(new LinkError('write-failed', `Ошибка отправки UDP: ${err.message}`))
                else resolve()
            })
        })
    }

    onMessage(listener: (data: Uint8Array, from: DatagramEndpoint) => void): () => void {
        return this.messageListeners.add((m) => listener(m.data, m.from))
    }

    onClose(listener: (error: LinkError) => void): () => void {
        return this.closeListeners.add(listener)
    }

    describe(): string {
        return `udp://${this.options.localAddress ?? '0.0.0.0'}:${this.options.localPort}`
    }
}