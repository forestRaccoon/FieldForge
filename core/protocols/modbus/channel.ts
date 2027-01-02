import { SerialLink, TcpLink, type ByteLink, type LinkError, type SerialLinkOptions, type TcpLinkOptions } from '@core/links'
import { concatBytes } from '@core/values'
import { Listeners } from '@core/utils/listeners'
import { sleep } from '@core/utils/time'
import { ProtocolError, closedError, timeoutError, toError } from '../errors'
import type { DriverConnectionState } from '../types'
import { checkCrc } from './crc16'
import {
    MBAP_HEADER,
    MBAP_MAX_LENGTH,
    RTU_MAX_FRAME,
    buildMbapFrame,
    buildRtuFrame,
    getRtuFrameLength,
    getRtuSilenceMs,
} from './framing'

const MAX_BACKOFF_MS = 10_000

export interface ChannelStatus {
    state: DriverConnectionState
    error: string | null
}

/** Кадр на линии: отправленный или принятый целиком (журнал обмена стенда). */
export interface ChannelTraffic {
    dir: 'tx' | 'rx'
    frame: Uint8Array
}

// =============================================================================
// ОЖИДАЮЩИЙ ЗАПРОС
// =============================================================================

class PendingRequest {
    readonly promise: Promise<Uint8Array>
    private settled = false
    private timer: ReturnType<typeof setTimeout> | null = null
    private resolveFn!: (pdu: Uint8Array) => void
    private rejectFn!: (error: Error) => void

    constructor(
        readonly unit: number,
        readonly transactionId: number,
        private readonly onSettle: () => void
    ) {
        this.promise = new Promise<Uint8Array>((resolve, reject) => {
            this.resolveFn = resolve
            this.rejectFn = reject
        })
    }

    /** Таймер запускается после отправки: на низких скоростях передача сама занимает время. */
    startTimer(timeoutMs: number): void {
        if (this.settled) return
        this.timer = setTimeout(() => this.reject(timeoutError(timeoutMs)), timeoutMs)
    }

    resolve(pdu: Uint8Array): void {
        if (this.finish()) this.resolveFn(pdu)
    }

    reject(error: Error): void {
        if (this.finish()) this.rejectFn(error)
    }

    private finish(): boolean {
        if (this.settled) return false
        this.settled = true
        if (this.timer) clearTimeout(this.timer)
        this.onSettle()
        return true
    }
}

// =============================================================================
// БАЗОВЫЙ КАНАЛ
// =============================================================================

/**
 * Канал Modbus поверх ByteLink: кадры, ожидание ответа, переподключение.
 * transact вызывается только мастером и строго по одному.
 */
export abstract class ModbusChannel {
    protected pending: PendingRequest | null = null

    private enabled = false
    private status: ChannelStatus = { state: 'stopped', error: null }
    private retryAt = 0
    private backoffMs = 0
    private readonly statusListeners = new Listeners<ChannelStatus>()
    private readonly trafficListeners = new Listeners<ChannelTraffic>()
    private readonly unsubscribe: Array<() => void>

    protected constructor(protected readonly link: ByteLink) {
        this.unsubscribe = [
            link.onData((chunk) => this.handleData(chunk)),
            link.onClose((error) => this.handleLost(error)),
        ]
    }

    abstract transact(unit: number, pdu: Uint8Array, timeoutMs: number): Promise<Uint8Array>
    protected abstract handleData(chunk: Uint8Array): void
    protected abstract resetBuffer(): void

    describe(): string {
        return this.link.describe()
    }

    getStatus(): ChannelStatus {
        return { ...this.status }
    }

    onStatusChange(listener: (status: ChannelStatus) => void): () => void {
        return this.statusListeners.add(listener)
    }

    onTraffic(listener: (traffic: ChannelTraffic) => void): () => void {
        return this.trafficListeners.add(listener)
    }

    /** Копия кадра — только если кто-то слушает: линиям проектов журнал не нужен. */
    protected traffic(dir: ChannelTraffic['dir'], frame: Uint8Array): void {
        if (this.trafficListeners.size > 0) this.trafficListeners.emit({ dir, frame: frame.slice() })
    }

    /** Разрешает обмен; соединение откроется при первом запросе. */
    enable(): void {
        this.enabled = true
        this.retryAt = 0
        this.backoffMs = 0
    }

    /** Соединение открыто или открывается сейчас: время открытия не входит во время ответа (диагностика). */
    ready(): Promise<void> {
        return this.ensureOpen()
    }

    /** Разрешает обмен и сразу открывает соединение. При ошибке канал остаётся включённым. */
    async start(): Promise<void> {
        this.enable()
        await this.ensureOpen()
    }

    async stop(): Promise<void> {
        this.enabled = false
        this.pending?.reject(closedError())
        this.resetBuffer()
        await this.link.close()
        this.setStatus({ state: 'stopped', error: null })
    }

    async dispose(): Promise<void> {
        await this.stop()
        for (const unsubscribe of this.unsubscribe) unsubscribe()
        this.statusListeners.clear()
    }

    protected async ensureOpen(): Promise<void> {
        if (!this.enabled) throw closedError()
        if (this.link.isOpen()) return

        const wait = this.retryAt - Date.now()
        if (wait > 0) {
            throw new ProtocolError('link', this.status.error ?? 'Нет соединения', { retryInMs: wait })
        }

        this.setStatus({ state: 'connecting', error: this.status.error })
        try {
            await this.link.open()
        } catch (e) {
            const message = toError(e).message
            this.backoffMs = Math.min(this.backoffMs ? this.backoffMs * 2 : 1000, MAX_BACKOFF_MS)
            this.retryAt = Date.now() + this.backoffMs
            this.setStatus({ state: 'error', error: message })
            throw new ProtocolError('link', message)
        }

        if (!this.enabled) {
            // stop() пришёл, пока открывались
            await this.link.close()
            throw closedError()
        }

        this.backoffMs = 0
        this.retryAt = 0
        this.setStatus({ state: 'connected', error: null })
    }

    /** Отправляет кадр и ждёт, пока handleData вызовет pending.resolve. */
    protected exchange(frame: Uint8Array, unit: number, transactionId: number, timeoutMs: number): Promise<Uint8Array> {
        const request = new PendingRequest(unit, transactionId, () => {
            if (this.pending === request) this.pending = null
            this.onSettled()
        })
        this.pending = request
        this.traffic('tx', frame)
        this.link.write(frame).then(
            () => {
                this.onWritten()
                request.startTimer(timeoutMs)
            },
            (e: unknown) => request.reject(new ProtocolError('link', toError(e).message))
        )
        return request.promise
    }

    protected onWritten(): void {}
    protected onSettled(): void {}

    private handleLost(error: LinkError): void {
        this.pending?.reject(new ProtocolError('link', error.message))
        this.resetBuffer()
        if (!this.enabled) return
        // Сразу пробуем переподключиться при следующем запросе
        this.retryAt = 0
        this.setStatus({ state: 'error', error: error.message })
    }

    private setStatus(next: ChannelStatus): void {
        if (next.state === this.status.state && next.error === this.status.error) return
        this.status = next
        this.statusListeners.emit({ ...next })
    }
}

// =============================================================================
// RTU
// =============================================================================

export interface RtuChannelOptions extends SerialLinkOptions {
    /** Дополнительная пауза между кадрами сверх 3.5 символа, мс. */
    interFrameDelay: number
}

export class RtuChannel extends ModbusChannel {
    private rx: Uint8Array = new Uint8Array(0)
    /** Время последнего байта на линии (отправка или приём). */
    private lastActivity = 0
    private readonly silenceMs: number
    private interFrameDelay: number

    constructor(options: RtuChannelOptions, link: ByteLink = new SerialLink(options)) {
        super(link)
        this.silenceMs = getRtuSilenceMs(options)
        this.interFrameDelay = options.interFrameDelay
    }

    setInterFrameDelay(ms: number): void {
        this.interFrameDelay = ms
    }

    async transact(unit: number, pdu: Uint8Array, timeoutMs: number): Promise<Uint8Array> {
        await this.ensureOpen()

        // Тишина на линии: и после ответа, и после таймаута (опоздавший ответ ещё может идти)
        const gap = this.lastActivity + this.silenceMs + this.interFrameDelay - Date.now()
        if (gap > 0) await sleep(gap)

        this.rx = new Uint8Array(0)
        return this.exchange(buildRtuFrame(unit, pdu), unit, 0, timeoutMs)
    }

    protected onWritten(): void {
        this.lastActivity = Date.now()
    }

    protected onSettled(): void {
        this.lastActivity = Date.now()
    }

    protected resetBuffer(): void {
        this.rx = new Uint8Array(0)
    }

    protected handleData(chunk: Uint8Array): void {
        this.lastActivity = Date.now()
        const pending = this.pending
        if (!pending) return // опоздавший ответ или помехи — отбрасываем

        this.rx = concatBytes([this.rx, chunk])

        for (;;) {
            const length = getRtuFrameLength(this.rx)
            if (length === null) {
                if (this.rx.length > RTU_MAX_FRAME) this.failFrame('Слишком длинный ответ')
                return
            }
            if (length < 0 || length > RTU_MAX_FRAME) {
                this.failFrame('Нераспознанный кадр ответа')
                return
            }
            if (this.rx.length < length) return

            const frame = this.rx.subarray(0, length)
            this.rx = this.rx.slice(length)
            this.traffic('rx', frame)

            if (!checkCrc(frame)) {
                this.failFrame('Ошибка CRC в ответе')
                return
            }
            // Кадр другого устройства (опоздавший ответ) — пропускаем и ждём свой
            if (frame[0] !== pending.unit) continue

            pending.resolve(frame.slice(1, length - 2))
            return
        }
    }

    private failFrame(message: string): void {
        this.rx = new Uint8Array(0)
        this.pending?.reject(new ProtocolError('frame', message))
    }
}

// =============================================================================
// TCP
// =============================================================================

export class TcpChannel extends ModbusChannel {
    private rx: Uint8Array = new Uint8Array(0)
    private transactionId = 0

    constructor(options: TcpLinkOptions, link: ByteLink = new TcpLink(options)) {
        super(link)
    }

    async transact(unit: number, pdu: Uint8Array, timeoutMs: number): Promise<Uint8Array> {
        await this.ensureOpen()
        this.transactionId = (this.transactionId + 1) & 0xffff
        const tid = this.transactionId
        return this.exchange(buildMbapFrame(tid, unit, pdu), unit, tid, timeoutMs)
    }

    protected resetBuffer(): void {
        this.rx = new Uint8Array(0)
    }

    /** Кадры собираются по полю length; ответы с чужим Transaction ID (опоздавшие) отбрасываются. */
    protected handleData(chunk: Uint8Array): void {
        this.rx = concatBytes([this.rx, chunk])

        for (;;) {
            if (this.rx.length < MBAP_HEADER) return

            const length = (this.rx[4] << 8) | this.rx[5]
            if (length < 2 || length > MBAP_MAX_LENGTH) {
                this.rx = new Uint8Array(0)
                this.pending?.reject(new ProtocolError('frame', 'Некорректный заголовок MBAP'))
                return
            }

            const total = 6 + length
            if (this.rx.length < total) return

            const frame = this.rx.slice(0, total)
            this.rx = this.rx.slice(total)
            this.traffic('rx', frame)

            const tid = (frame[0] << 8) | frame[1]
            const protocolId = (frame[2] << 8) | frame[3]
            const pending = this.pending
            if (protocolId !== 0 || !pending || tid !== pending.transactionId) continue

            // Unit ID не сверяется: устройства без шлюза часто отвечают 0 или 255
            pending.resolve(frame.slice(MBAP_HEADER))
        }
    }
}