import { z } from 'zod'
import {
    BACNET_MAX_INSTANCE,
    describeLink,
    getBacnetObjectRole,
    getBacnetValueClass,
    numberToIpv4,
    parseCidr,
    parseDeviceAddress,
    type BacnetAddress,
    type BacnetIpAddress,
    type BacnetIpEnvironment,
    type DeviceAddress,
    type Profile,
    type ProfileParameter,
    type ProjectEnvironment,
} from '@core/models'
import { UdpLink, type DatagramEndpoint, type DatagramLink, type VirtualLinks } from '@core/links'
import { bytesToHex, fromWire, toWire } from '@core/values'
import { Listeners } from '@core/utils/listeners'
import { createLogger } from '@core/utils/logger'
import {
    DeviceExceptionError,
    ProtocolError,
    abortedError,
    closedError,
    isProtocolError,
    timeoutError,
    toError,
} from '../errors'
import { LinkStats, measured, type LinkStatsSnapshot } from '../diagnostics'
import { RequestQueue } from '../queue'
import type {
    DeviceEvent,
    DeviceTarget,
    DriverStatus,
    IdentificationResult,
    ProtocolDriver,
    ReadOutcome,
    RequestOptions,
    ScanCallbacks,
    ScanFound,
    WriteItem,
    WriteOutcome,
} from '../types'
import {
    OBJECT_TYPE_CODES,
    PROPERTY_CODES,
    decodeFrame,
    decodeReadPropertyAck,
    describeAbort,
    describeBacnetError,
    describeReject,
    encodeReadProperty,
    encodeWhoIs,
    encodeWriteProperty,
    toWireValue,
    type Apdu,
    type BacnetRoute,
    type NpduSource,
    type BacnetValue,
    type WriteValue,
} from './encoding'
import { identifyBacnetDevice } from './identification'

const log = createLogger('BacnetDriver')

/** После стольких таймаутов подряд обмен с устройством в этой пачке прекращается. */
const MAX_CONSECUTIVE_TIMEOUTS = 2

const ScanRequestSchema = z
    .object({
        timeout: z.number().int().min(100).max(30_000),
        instanceRange: z
            .tuple([z.number().int().min(0).max(BACNET_MAX_INSTANCE), z.number().int().min(0).max(BACNET_MAX_INSTANCE)])
            .refine((r) => r[0] <= r[1], 'Начало диапазона больше конца')
            .optional(),
    })
    .strict()
type ScanRequest = z.infer<typeof ScanRequestSchema>

/** Ответ на Who-Is: устройство, его vendorIdentifier и адрес (за маршрутизатором — с route). */
export interface BacnetDiscovered {
    address: BacnetIpAddress
    vendorId: number
}

/** Кадр в журнал обмена: отправленный или принятый датаграммой как есть. */
export interface BacnetFrame {
    dir: 'tx' | 'rx'
    data: Uint8Array
    peer: DatagramEndpoint
}

interface Pending {
    from: string
    resolve: (apdu: Apdu) => void
    reject: (e: Error) => void
}

function isFatal(e: unknown): boolean {
    return isProtocolError(e, 'link') || isProtocolError(e, 'closed') || isProtocolError(e, 'aborted')
}

function hexToBytes(hex: string): Uint8Array {
    return Uint8Array.from(hex.match(/../g) ?? [], (h) => parseInt(h, 16))
}

/** Ошибка устройства BACnet: код > 0xFF, чтобы интерфейс не принял его за исключение Modbus. */
function deviceError(service: number, errorClass: number, errorCode: number): DeviceExceptionError {
    return new DeviceExceptionError(service, 0x10000 + errorClass * 256 + errorCode, describeBacnetError(errorClass, errorCode))
}

/**
 * BACnet/IP-клиент, два UDP-сокета:
 *  - client — свободный порт: запросы и Who-Is, ответы приходят только сюда. Если бы запросы шли
 *    с 47808, а на этом же ПК работает другое BACnet-приложение (симулятор, другой BACnet-клиент), Windows отдаёт
 *    адресный ответ одному из сокетов на порту — часто чужому, и опрос висит на таймаутах;
 *  - listener — protocol.localPort (47808): широковещательные I-Am (устройства часто отвечают так).
 * Запросы — по одному через очередь с приоритетами: опросы и действия пользователя не перемешиваются.
 * shortcut: регистрация foreign device в BBMD (protocol.bbmd) не выполняется — устройства
 * в другой подсети доступны только через маршрутизатор с адресом в нашей; нужна для сетей за BBMD.
 */
export class BacnetDriver implements ProtocolDriver {
    readonly kind = 'bacnet-ip' as const
    readonly family = 'bacnet' as const

    private env: BacnetIpEnvironment
    private readonly client: DatagramLink
    private readonly listener: DatagramLink
    private readonly queue = new RequestQueue()
    private readonly stats = new LinkStats()
    private readonly pending = new Map<number, Pending>()
    private readonly statusListeners = new Listeners<DriverStatus>()
    private readonly eventListeners = new Listeners<DeviceEvent>()
    private readonly iAmListeners = new Listeners<{ deviceInstance: number; vendorId: number; from: DatagramEndpoint; source: NpduSource | null }>()
    private readonly frameListeners = new Listeners<BacnetFrame>()
    private readonly unsubscribe: Array<() => void> = []
    private status: DriverStatus
    private invokeId = 0
    private running = false

    constructor(env: ProjectEnvironment, links?: VirtualLinks) {
        if (env.kind !== 'bacnet-ip') throw new Error(`Окружение ${env.kind} не является BACnet/IP`)
        this.env = env
        this.client = links?.udp() ?? new UdpLink({ localPort: 0, broadcast: true })
        this.listener = links?.udp() ?? new UdpLink({ localPort: env.protocol.localPort, broadcast: true })
        this.status = { state: 'stopped', error: null, description: this.describe(), endpoints: [] }
        this.unsubscribe.push(
            this.client.onMessage((data, from) => this.onMessage(data, from)),
            this.listener.onMessage((data, from) => this.onMessage(data, from)),
            this.client.onClose((e) => {
                this.failPending(new ProtocolError('link', e.message))
                if (this.running) this.setStatus('error', e.message)
            })
        )
    }

    // ===========================================================================
    // ЖИЗНЕННЫЙ ЦИКЛ
    // ===========================================================================

    async start(): Promise<void> {
        this.running = true
        this.setStatus('connecting', null)
        try {
            await this.client.open()
        } catch (e) {
            this.setStatus('error', toError(e).message)
            return
        }
        // Без прослушивающего порта работают чтение и запись; не будут видны только широковещательные I-Am
        await this.listener.open().catch((e: unknown) => log.warn(`Порт ${this.env.protocol.localPort} не открыт: ${toError(e).message}`))
        this.setStatus('connected', null)
    }

    async stop(): Promise<void> {
        this.running = false
        this.queue.rejectAll(closedError())
        this.failPending(closedError())
        await this.client.close()
        await this.listener.close()
        this.setStatus('stopped', null)
    }

    async dispose(): Promise<void> {
        await this.stop()
        for (const off of this.unsubscribe.splice(0)) off()
    }

    getStatus(): DriverStatus {
        return this.status
    }

    getDiagnostics(address: DeviceAddress): LinkStatsSnapshot | null {
        const a = parseDeviceAddress('bacnet-ip', address)
        return a ? this.stats.get(this.statsKey(a)) : null
    }

    resetDiagnostics(): void {
        this.stats.reset()
    }

    get diagnosticsVersion(): number {
        return this.stats.version
    }

    /** Устройство в счётчиках: адрес и порт, за маршрутизатором — ещё сеть и MAC. */
    private statsKey(address: BacnetIpAddress): string {
        const at = `${address.host}:${address.port ?? this.env.protocol.port}`
        return address.route ? `${at}/${address.route.network}:${address.route.mac.toLowerCase()}` : at
    }

    onStatusChange(listener: (status: DriverStatus) => void): () => void {
        return this.statusListeners.add(listener)
    }

    onDeviceEvent(listener: (event: DeviceEvent) => void): () => void {
        return this.eventListeners.add(listener)
    }

    /** Все отправленные и принятые датаграммы — для журнала обмена. */
    onFrame(listener: (frame: BacnetFrame) => void): () => void {
        return this.frameListeners.add(listener)
    }

    applySettings(env: ProjectEnvironment): void {
        if (env.kind !== 'bacnet-ip') throw new Error('Вид окружения изменился: драйвер нужно пересоздать')
        this.env = env
    }

    async retainDevices(_addresses: DeviceAddress[]): Promise<void> {
        // Соединений на устройство нет — освобождать нечего
    }

    // ===========================================================================
    // ЧТЕНИЕ И ЗАПИСЬ
    // ===========================================================================

    async readMany(target: DeviceTarget, parameters: ProfileParameter[], options: RequestOptions): Promise<Map<string, ReadOutcome>> {
        const results = new Map<string, ReadOutcome>()
        const address = target.address as BacnetIpAddress
        let fatal: Error | null = null
        let timeouts = 0
        for (const p of parameters) {
            const bn = p.address.bacnet
            if (!bn) {
                results.set(p.key, { ok: false, error: new ProtocolError('unsupported', `Параметр ${p.key} без адреса BACnet`) })
                continue
            }
            if (fatal) {
                results.set(p.key, { ok: false, error: fatal })
                continue
            }
            try {
                const value = await this.readAddress(address, bn, options)
                results.set(p.key, { ok: true, value: fromWire(p, 'bacnet', toWireValue(value, p.key)) })
                timeouts = 0
            } catch (e) {
                const error = toError(e)
                results.set(p.key, { ok: false, error })
                if (isFatal(error) || (isProtocolError(error, 'timeout') && ++timeouts >= MAX_CONSECUTIVE_TIMEOUTS)) fatal = error
            }
        }
        return results
    }

    async writeMany(target: DeviceTarget, items: WriteItem[], options: RequestOptions): Promise<Map<string, WriteOutcome>> {
        const results = new Map<string, WriteOutcome>()
        const address = target.address as BacnetIpAddress
        let fatal: Error | null = null
        for (const { parameter: p, value } of items) {
            const bn = p.address.bacnet
            if (fatal || !bn) {
                results.set(p.key, {
                    ok: false,
                    error: fatal ?? new ProtocolError('unsupported', `Параметр ${p.key} без адреса BACnet`),
                })
                continue
            }
            try {
                const wire = toWire(p, 'bacnet', value)
                if (typeof wire !== 'number') throw new ProtocolError('unsupported', `Параметр ${p.key}: запись строк в BACnet не поддерживается`)
                await this.writeAddress(address, bn, writeValueOf(bn, wire), options)
                results.set(p.key, { ok: true })
            } catch (e) {
                const error = toError(e)
                results.set(p.key, { ok: false, error })
                // Устройство перестало отвечать посреди пачки — остаток не пишем: состояние станет неполным
                if (isFatal(error) || isProtocolError(error, 'timeout')) fatal = error
            }
            options.onWritten?.()
        }
        return results
    }

    /** Свойство объекта; у объекта device instance — из адреса устройства. */
    readAddress(address: BacnetIpAddress, bn: BacnetAddress, options: RequestOptions): Promise<BacnetValue> {
        const instance = bn.objectType === 'device' ? address.deviceInstance : bn.instance!
        return this.readProperty(address, OBJECT_TYPE_CODES[bn.objectType], instance, PROPERTY_CODES[bn.property], options)
    }

    async readProperty(
        address: BacnetIpAddress,
        objectType: number,
        instance: number,
        property: number,
        options: RequestOptions,
        arrayIndex?: number
    ): Promise<BacnetValue> {
        const apdu = await this.request(
            address,
            (id, route) => encodeReadProperty(id, objectType, instance, property, route, arrayIndex),
            options
        )
        if (apdu.type !== 'complex-ack') throw new ProtocolError('frame', 'Ожидался ответ ReadProperty-ACK')
        if (apdu.segmented) throw new ProtocolError('unsupported', 'Сегментированный ответ не поддерживается')
        try {
            return decodeReadPropertyAck(apdu.payload)
        } catch (e) {
            throw new ProtocolError('frame', toError(e).message)
        }
    }

    private writeAddress(address: BacnetIpAddress, bn: BacnetAddress, value: WriteValue, options: RequestOptions): Promise<void> {
        const instance = bn.objectType === 'device' ? address.deviceInstance : bn.instance!
        // Приоритет — только командуемым объектам (output/value): у остальных его быть не должно
        const role = getBacnetObjectRole(bn.objectType)
        const priority = role === 'output' || role === 'value' ? this.env.protocol.writePriority : null
        return this.writeProperty(address, OBJECT_TYPE_CODES[bn.objectType], instance, PROPERTY_CODES[bn.property], value, priority, options)
    }

    /** priority null — без приоритета (объект не командуемый). */
    async writeProperty(
        address: BacnetIpAddress,
        objectType: number,
        instance: number,
        property: number,
        value: WriteValue,
        priority: number | null,
        options: RequestOptions
    ): Promise<void> {
        const apdu = await this.request(
            address,
            (id, route) => encodeWriteProperty(id, objectType, instance, property, value, priority, route),
            options
        )
        if (apdu.type !== 'simple-ack') throw new ProtocolError('frame', 'Ожидалось подтверждение WriteProperty')
    }

    // ===========================================================================
    // ОПОЗНАНИЕ И СКАНИРОВАНИЕ
    // ===========================================================================

    identify(address: DeviceAddress, catalog: Profile[], options: RequestOptions): Promise<IdentificationResult> {
        return identifyBacnetDevice(this, address as BacnetIpAddress, catalog, options)
    }

    parseScanRequest(input: unknown): unknown {
        return ScanRequestSchema.parse(input)
    }

    /**
     * Who-Is на широковещательный адрес подсети и сбор I-Am за timeout.
     * Затем каждое ответившее устройство опознаётся по объекту device и отпечатку.
     */
    async scan(raw: unknown, catalog: Profile[], signal: AbortSignal, callbacks: ScanCallbacks = {}): Promise<ScanFound[]> {
        const request = raw as ScanRequest
        // Слушаем ответы; прогресс — первая половина шкалы
        const discovered = await this.discover(request.timeout, request.instanceRange ?? this.env.scan.instanceRange, signal, (elapsed, count) =>
            callbacks.onProgress?.({ total: 100, scanned: Math.round((elapsed / request.timeout) * 50), found: count, current: 'Who-Is' })
        )

        const found: ScanFound[] = []
        const devices = discovered.map((d) => d.address)
        for (const [i, address] of devices.entries()) {
            if (signal.aborted) break
            callbacks.onProgress?.({
                total: 100,
                scanned: 50 + Math.round((i / Math.max(1, devices.length)) * 50),
                found: devices.length,
                current: `${address.host} · #${address.deviceInstance}`,
            })
            let identification: IdentificationResult = { method: null, identity: null, candidates: [] }
            try {
                // Одна повторная попытка: молчащее устройство не задерживает сканирование надолго
                identification = await this.identify(address, catalog, { priority: 'scan', signal, retries: Math.min(1, this.env.protocol.retries) })
            } catch (e) {
                if (signal.aborted) break
                log.debug(`Опознание #${address.deviceInstance}: ${toError(e).message}`)
            }
            const item = { address, identification }
            found.push(item)
            callbacks.onFound?.(item)
        }
        callbacks.onProgress?.({ total: 100, scanned: 100, found: found.length, current: '' })
        return found
    }

    /**
     * Who-Is на широковещательный адрес подсети и сбор I-Am за timeout (ms).
     * Устройство за маршрутизатором — с route из NPDU: запросы к нему идут через маршрутизатор.
     */
    async discover(
        timeout: number,
        range: [number, number] | undefined,
        signal: AbortSignal | undefined,
        onProgress?: (elapsed: number, found: number) => void
    ): Promise<BacnetDiscovered[]> {
        if (!this.client.isOpen()) throw new ProtocolError('closed', 'Связь BACnet/IP не открыта')
        const seen = new Map<number, BacnetDiscovered>()
        const off = this.iAmListeners.add(({ deviceInstance, vendorId, from, source }) => {
            if (range && (deviceInstance < range[0] || deviceInstance > range[1])) return
            if (seen.has(deviceInstance)) return
            const port = from.port !== this.env.protocol.port ? from.port : undefined
            // SADR длиннее 7 байт адресом устройства не записать — такое устройство видно без маршрута
            const route = source && source.mac.length >= 1 && source.mac.length <= 7 ? { network: source.network, mac: bytesToHex(source.mac, '') } : undefined
            seen.set(deviceInstance, { address: { host: from.host, deviceInstance, ...(port ? { port } : {}), ...(route ? { route } : {}) }, vendorId })
        })
        try {
            await this.send(encodeWhoIs(range), { host: this.broadcastAddress(), port: this.env.protocol.port })
            const started = Date.now()
            while (Date.now() - started < timeout && !signal?.aborted) {
                await sleep(Math.min(250, timeout - (Date.now() - started)))
                onProgress?.(Date.now() - started, seen.size)
            }
        } finally {
            off()
        }
        return [...seen.values()]
    }

    // ===========================================================================
    // ОБМЕН
    // ===========================================================================

    private async send(frame: Uint8Array, to: DatagramEndpoint): Promise<void> {
        await this.client.send(frame, to)
        this.frameListeners.emit({ dir: 'tx', data: frame, peer: to })
    }

    /** Подтверждаемый запрос через очередь: таймаут и повторы — из настроек протокола. */
    private request(
        address: BacnetIpAddress,
        build: (invokeId: number, route?: BacnetRoute) => Uint8Array,
        options: RequestOptions
    ): Promise<Apdu> {
        const to = { host: address.host, port: address.port ?? this.env.protocol.port }
        const route = address.route ? { network: address.route.network, mac: hexToBytes(address.route.mac) } : undefined
        const timeout = options.timeout ?? this.env.protocol.timeout
        const retries = options.retries ?? this.env.protocol.retries

        return this.queue.enqueue(
            options.priority,
            async () => {
                if (!this.client.isOpen()) throw closedError()
                let lastError: Error = timeoutError(timeout)
                for (let attempt = 0; attempt <= retries; attempt++) {
                    if (options.signal?.aborted) throw abortedError()
                    const id = this.nextInvokeId()
                    try {
                        return await measured(this.stats, this.statsKey(address), attempt > 0, async () =>
                            checkReply(await this.exchange(id, build(id, route), to, timeout, options.signal))
                        )
                    } catch (e) {
                        lastError = toError(e)
                        if (!isProtocolError(lastError, 'timeout')) throw lastError
                    }
                }
                throw lastError
            },
            options.signal
        )
    }

    private exchange(id: number, frame: Uint8Array, to: DatagramEndpoint, timeout: number, signal?: AbortSignal): Promise<Apdu> {
        return new Promise<Apdu>((resolve, reject) => {
            const done = () => {
                clearTimeout(timer)
                signal?.removeEventListener('abort', onAbort)
                this.pending.delete(id)
            }
            const onAbort = () => {
                done()
                reject(abortedError())
            }
            const timer = setTimeout(() => {
                done()
                reject(timeoutError(timeout))
            }, timeout)
            signal?.addEventListener('abort', onAbort, { once: true })
            this.pending.set(id, {
                from: to.host,
                resolve: (apdu) => {
                    done()
                    resolve(apdu)
                },
                reject: (e) => {
                    done()
                    reject(e)
                },
            })
            this.send(frame, to).catch((e: unknown) => {
                done()
                reject(new ProtocolError('link', toError(e).message))
            })
        })
    }

    private onMessage(data: Uint8Array, from: DatagramEndpoint): void {
        this.frameListeners.emit({ dir: 'rx', data, peer: from })
        let frame
        try {
            frame = decodeFrame(data)
        } catch (e) {
            log.debug(`Некорректный кадр от ${from.host}: ${toError(e).message}`)
            return
        }
        if (!frame) return
        const { apdu } = frame
        if (apdu.type === 'i-am') {
            this.iAmListeners.emit({ deviceInstance: apdu.deviceInstance, vendorId: apdu.vendorId, from, source: frame.source })
            // Устройство объявило себя (включилось, ответило на Who-Is) — оно на связи
            this.eventListeners.emit({
                type: 'alive',
                address: { host: from.host, deviceInstance: apdu.deviceInstance },
            })
            return
        }
        // Чужой запрос (здесь мы клиент) или сообщение сетевого уровня — не ответ на наш запрос
        if (!('invokeId' in apdu) || apdu.type === 'confirmed-request') return
        const waiter = this.pending.get(apdu.invokeId)
        if (waiter && waiter.from === from.host) waiter.resolve(apdu)
    }

    private nextInvokeId(): number {
        // Запросы идут по одному, но после таймаута старый ответ может прийти поздно — номер меняется
        this.invokeId = (this.invokeId + 1) % 256
        return this.invokeId
    }

    private failPending(error: Error): void {
        for (const waiter of [...this.pending.values()]) waiter.reject(error)
    }

    private broadcastAddress(): string {
        const cidr = parseCidr(this.env.link.network)
        if (!cidr) return '255.255.255.255'
        return numberToIpv4(cidr.network + 2 ** (32 - cidr.prefix) - 1)
    }

    private describe(): string {
        return `${describeLink(this.env.link)} · UDP ${this.env.protocol.localPort}`
    }

    private setStatus(state: DriverStatus['state'], error: string | null): void {
        this.status = { state, error, description: this.describe(), endpoints: [] }
        this.statusListeners.emit(this.status)
    }
}

// =============================================================================
// ПРЕОБРАЗОВАНИЯ
// =============================================================================

function checkReply(apdu: Apdu): Apdu {
    switch (apdu.type) {
        case 'error':
            throw deviceError(apdu.service, apdu.errorClass, apdu.errorCode)
        case 'reject':
            throw new DeviceExceptionError(0, 0x20000 + apdu.reason, describeReject(apdu.reason))
        case 'abort':
            throw new DeviceExceptionError(0, 0x30000 + apdu.reason, describeAbort(apdu.reason))
        default:
            return apdu
    }
}

/** analog — REAL, binary — ENUMERATED (0/1), multiState — UNSIGNED (состояние с 1). */
function writeValueOf(bn: BacnetAddress, wire: number): WriteValue {
    switch (getBacnetValueClass(bn.objectType)) {
        case 'analog':
            return { kind: 'real', value: wire }
        case 'binary':
            return { kind: 'enumerated', value: wire }
        default:
            return { kind: 'unsigned', value: wire }
    }
}

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)))
}
