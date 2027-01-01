import {
    AppError,
    BACNET_COMMANDABLE_TYPES,
    BENCH_MAX_OBJECTS,
    BacnetIpEnvironmentSchema,
    bacnetObjectLabel,
    type BacnetIpAddress,
    type BenchBacnetDevice,
    type BenchBacnetObject,
    type BenchBacnetPoint,
    type BenchBacnetSession,
    type BenchPointState,
    type BenchSessionState,
    type BenchValueType,
    type ErrorPayload,
} from '@core/models'
import { BacnetDriver } from '@core/protocols/bacnet/driver'
import type { BacnetValue, WriteValue } from '@core/protocols/bacnet/encoding'
import { ProtocolError, isDeviceExceptionError, isProtocolError } from '@core/protocols/errors'
import type { RequestOptions } from '@core/protocols/types'
import { toErrorPayload } from '@core/runtime/errors'
import { sleep } from '@core/utils/time'
import { bytesToHex } from '@core/values'
import { TrafficRing } from './traffic'

/** Шаг планировщика: правка точек или запись подхватываются не позже чем через него. */
const TICK_MS = 50
/** Ожидание I-Am после Who-Is, мс. */
const DISCOVER_MS = 3000
const DEVICE = 8
const PROP = { objectList: 76, objectName: 77, modelName: 70, vendorName: 121, presentValue: 85, statusFlags: 111, units: 117 }

const EMPTY_POINT: BenchPointState = { value: null, type: null, flags: null, at: null, error: null, tx: 0, err: 0, ms: null }

const deviceKey = (d: BacnetIpAddress) => `${d.host}:${d.port ?? ''}/${d.route ? `${d.route.network}:${d.route.mac}` : ''}#${d.deviceInstance}`

/** Точка читает тот же объект того же устройства: иначе прежнее значение ей не принадлежит. */
const samePoint = (a: BenchBacnetPoint, b: BenchBacnetPoint) =>
    deviceKey(a.device) === deviceKey(b.device) && a.objectType === b.objectType && a.instance === b.instance

/** Связь закрыта или запрос отменён — дальше спрашивать бессмысленно. */
const isFatal = (e: unknown) => isProtocolError(e, 'closed') || isProtocolError(e, 'aborted') || isProtocolError(e, 'link')

/** Устройство ответило, но свойства нет (или не разобрать) — значение null, не ошибка опроса. */
function orNull<T>(read: Promise<BacnetValue>, pick: (v: BacnetValue) => T | null): Promise<T | null> {
    return read.then(pick, (e: unknown) => {
        if (isDeviceExceptionError(e) || isProtocolError(e, 'frame')) return null
        throw e
    })
}

const textOf = (v: BacnetValue) => (v.tag === 'string' ? v.value : null)
const unitsOf = (v: BacnetValue) => (v.tag === 'number' ? v.value : null)
/** statusFlags: in-alarm, fault, overridden, out-of-service → биты 0–3. */
const flagsOf = (v: BacnetValue) => (v.tag === 'bits' ? v.value.slice(0, 4).reduce((acc, bit, i) => acc | (bit ? 1 << i : 0), 0) : null)

function valueOf(v: BacnetValue): Pick<BenchPointState, 'value' | 'type'> {
    switch (v.tag) {
        case 'number':
            return { value: v.value, type: v.kind }
        case 'boolean':
            return { value: v.value, type: 'boolean' }
        case 'string':
            return { value: v.value, type: 'string' }
        case 'null':
            return { value: null, type: 'null' }
        default:
            return { value: null, type: 'other' }
    }
}

/** Тип записи — как у прочитанного значения; не читалось — по классу объекта: analog — REAL, binary — ENUMERATED, multi-state — UNSIGNED. */
export function writeValueOf(objectType: number, read: BenchValueType | null, value: number): WriteValue {
    const byClass = [0, 1, 2].includes(objectType) ? 'real' : [3, 4, 5].includes(objectType) ? 'enumerated' : [13, 14, 19].includes(objectType) ? 'unsigned' : null
    const kind = read === 'string' || read === 'other' ? null : read && read !== 'null' ? read : byClass
    if (kind === null) throw new AppError('bad-request', read === 'string' ? 'Строковые значения не записываются' : 'Тип значения неизвестен — дождитесь чтения')
    if (kind === 'boolean') return { kind, value: value !== 0 }
    if ((kind === 'unsigned' || kind === 'enumerated') && !(Number.isInteger(value) && value >= 0 && value <= 0xffffffff)) {
        throw new AppError('bad-request', 'Нужно целое число от 0')
    }
    if (kind === 'signed' && !(Number.isInteger(value) && Math.abs(value) <= 0x7fffffff)) throw new AppError('bad-request', 'Нужно целое число')
    return { kind, value }
}

/** Окружение драйвера из настроек стенда: запросы и широковещательные I-Am — на одном порту. */
function envOf(s: BenchBacnetSession) {
    return BacnetIpEnvironmentSchema.parse({
        id: s.id,
        kind: 'bacnet-ip',
        link: s.link.ip,
        protocol: { timeout: s.timeoutMs, retries: s.retries, localPort: s.link.port, port: s.link.port, writePriority: s.writePriority },
    })
}

/**
 * Клиент BACnet/IP стенда: Who-Is и список устройств, object-list устройства, опрос точек
 * (presentValue, statusFlags; units — один раз), запись с приоритетом и её снятие, журнал датаграмм.
 */
export class BenchBacnetClient {
    private driver: BacnetDriver | null = null
    private loop: AbortController | null = null
    private connecting: Promise<void> | null = null
    private status: BenchSessionState['status'] = 'stopped'
    private error: string | null = null
    private nextAt = 0
    private discovered: BenchBacnetDevice[] = []
    private readonly points = new Map<string, BenchPointState>()
    private readonly traffic = new TrafficRing()
    private unsubscribe: Array<() => void> = []

    constructor(
        public config: BenchBacnetSession,
        private readonly changed: () => void
    ) {}

    state(): BenchSessionState {
        return {
            status: this.status,
            error: this.error,
            takenBy: null,
            polls: {},
            points: Object.fromEntries(this.points),
            discovered: this.discovered,
        }
    }

    trafficSince(cursor: number) {
        return this.traffic.since(cursor)
    }

    // ===========================================================================
    // СВЯЗЬ
    // ===========================================================================

    /** Сетевой интерфейс не занимается, как COM-порт: забирать нечего. */
    connect(): Promise<void> {
        this.connecting ??= this.doConnect().finally(() => {
            this.connecting = null
        })
        return this.connecting
    }

    private async doConnect(): Promise<void> {
        if (this.driver) return
        const driver = new BacnetDriver(envOf(this.config))
        this.unsubscribe = [
            driver.onStatusChange((s) => {
                this.status = s.state
                this.error = s.error
                this.changed()
            }),
            driver.onFrame(({ dir, data, peer }) => this.log(dir, `${peer.host}:${peer.port}  ${bytesToHex(data)}`)),
        ]
        this.driver = driver
        this.error = null
        this.nextAt = 0
        await driver.start()
        // UDP-порт не открылся — причина видна в состоянии, опрашивать нечем
        if (driver.getStatus().state !== 'connected') return
        const loop = new AbortController()
        this.loop = loop
        void this.run(loop.signal)
    }

    async disconnect(): Promise<void> {
        this.loop?.abort()
        this.loop = null
        const driver = this.driver
        this.driver = null
        await driver?.dispose()
        for (const off of this.unsubscribe.splice(0)) off()
        this.status = 'stopped'
        this.error = null
        this.changed()
    }

    private requireDriver(): BacnetDriver {
        if (!this.driver || !this.loop) throw new AppError('not-connected', 'Подключение не включено')
        return this.driver
    }

    // ===========================================================================
    // НАСТРОЙКИ
    // ===========================================================================

    /** Другой интерфейс или порт — переподключение, остальное — на ходу. */
    async apply(next: BenchBacnetSession): Promise<void> {
        const prev = this.config
        this.config = next
        for (const id of Array.from(this.points.keys())) {
            const now = next.points.find((p) => p.id === id)
            const old = prev.points.find((p) => p.id === id)
            if (!now || !old || !samePoint(old, now)) this.points.delete(id)
        }
        this.nextAt = 0
        if (JSON.stringify(prev.link) !== JSON.stringify(next.link)) {
            this.discovered = []
            if (this.driver) {
                await this.disconnect()
                await this.connect()
            }
        } else this.driver?.applySettings(envOf(next))
        this.changed()
    }

    /** Счётчики точек и журнал — с нуля. */
    reset(): void {
        for (const [id, s] of this.points) this.points.set(id, { ...s, tx: 0, err: 0 })
        this.traffic.clear()
        this.changed()
    }

    // ===========================================================================
    // ПОИСК И ОБЪЕКТЫ
    // ===========================================================================

    /** Who-Is, затем objectName, vendorName и modelName каждого ответившего; список — в состоянии, результат — сколько нашлось. */
    async discover(signal?: AbortSignal): Promise<number> {
        const driver = this.requireDriver()
        const found = await driver.discover(DISCOVER_MS, undefined, signal)
        found.sort((a, b) => a.address.deviceInstance - b.address.deviceInstance)
        const devices: BenchBacnetDevice[] = []
        for (const { address, vendorId } of found) {
            const options: RequestOptions = { priority: 'user', signal, retries: 0 }
            const text = (property: number) =>
                orNull(driver.readProperty(address, DEVICE, address.deviceInstance, property, options), textOf).catch((e: unknown) => {
                    if (isFatal(e)) throw e
                    return null
                })
            const name = await text(PROP.objectName)
            // Не ответил на objectName — остальное тоже не прочитать
            const vendor = name === null ? null : await text(PROP.vendorName)
            const model = name === null ? null : await text(PROP.modelName)
            devices.push({ address, vendorId, name, vendor, model })
        }
        this.discovered = devices
        this.changed()
        return devices.length
    }

    /** object-list по одному элементу (без сегментации), затем objectName каждого объекта. Объект device не входит. */
    async browse(device: BacnetIpAddress, signal?: AbortSignal): Promise<{ objects: BenchBacnetObject[]; total: number }> {
        const driver = this.requireDriver()
        const options: RequestOptions = { priority: 'user', signal }
        const length = await driver.readProperty(device, DEVICE, device.deviceInstance, PROP.objectList, options, 0)
        if (length.tag !== 'number') throw new ProtocolError('frame', 'Устройство не вернуло длину списка объектов')
        const objects: BenchBacnetObject[] = []
        for (let i = 1; i <= Math.min(length.value, BENCH_MAX_OBJECTS); i++) {
            const id = await driver.readProperty(device, DEVICE, device.deviceInstance, PROP.objectList, options, i)
            if (id.tag === 'objectId' && id.type !== DEVICE) objects.push({ objectType: id.type, instance: id.instance, name: null })
        }
        let timeouts = 0
        for (const o of objects) {
            try {
                o.name = await orNull(driver.readProperty(device, o.objectType, o.instance, PROP.objectName, options), textOf)
                timeouts = 0
            } catch (e) {
                // Устройство замолчало — не ждать таймаут на каждом оставшемся объекте
                if (isFatal(e) || (isProtocolError(e, 'timeout') && ++timeouts >= 2)) throw e
            }
        }
        return { objects, total: length.value }
    }

    // ===========================================================================
    // ОПРОС И ЗАПИСЬ
    // ===========================================================================

    private async run(signal: AbortSignal): Promise<void> {
        while (!signal.aborted) {
            if (Date.now() < this.nextAt) {
                await sleep(TICK_MS)
                continue
            }
            this.nextAt = Date.now() + this.config.intervalMs
            // Устройство не ответило — остальные его точки в этом круге таймаутов не ждут
            const silent = new Map<string, ErrorPayload>()
            for (const p of this.config.points) {
                if (signal.aborted) return
                if (p.enabled) await this.poll(p, silent, signal)
            }
        }
    }

    private async poll(p: BenchBacnetPoint, silent: Map<string, ErrorPayload>, signal: AbortSignal): Promise<void> {
        const driver = this.driver
        if (!driver) return
        const key = deviceKey(p.device)
        const prev = this.points.get(p.id) ?? EMPTY_POINT
        const skipped = silent.get(key)
        if (skipped) {
            this.points.set(p.id, { ...prev, at: Date.now(), error: skipped, ms: null })
            this.changed()
            return
        }
        const started = Date.now()
        const options: RequestOptions = { priority: 'status', signal }
        const read = (property: number) => driver.readProperty(p.device, p.objectType, p.instance, property, options)
        try {
            const value = await read(PROP.presentValue)
            const flags = await orNull(read(PROP.statusFlags), flagsOf)
            const units = prev.units !== undefined ? prev.units : await orNull(read(PROP.units), unitsOf)
            if (signal.aborted || !this.current(p)) return
            this.points.set(p.id, { ...valueOf(value), flags, units, at: Date.now(), error: null, tx: prev.tx + 1, err: prev.err, ms: Date.now() - started })
        } catch (e) {
            if (signal.aborted || !this.current(p)) return
            const error = toErrorPayload(e)
            if (isProtocolError(e, 'timeout')) silent.set(key, error)
            // Та же причина подряд — одна строка в журнале
            if (prev.error?.message !== error.message) this.log('err', `#${p.device.deviceInstance} ${bacnetObjectLabel(p.objectType, p.instance)}: ${error.message}`)
            this.points.set(p.id, { ...prev, at: Date.now(), error, tx: prev.tx + 1, err: prev.err + 1, ms: null })
        }
        this.changed()
    }

    /** Точка не удалена и читает тот же объект — ответ после правки не записывается в новую. */
    private current(p: BenchBacnetPoint): boolean {
        const now = this.config.points.find((x) => x.id === p.id)
        return now != null && samePoint(now, p)
    }

    /** presentValue: число — с приоритетом подключения (у командуемых объектов), null — снять запись с этого приоритета. */
    async writePoint(pointId: string, value: number | null): Promise<void> {
        const driver = this.requireDriver()
        const p = this.config.points.find((x) => x.id === pointId)
        if (!p) throw new AppError('not-found', 'Точка не найдена', { id: pointId })
        const commandable = BACNET_COMMANDABLE_TYPES.includes(p.objectType)
        if (value === null && !commandable) throw new AppError('bad-request', 'Снять запись можно только у командуемого объекта')
        const wire: WriteValue = value === null ? { kind: 'null' } : writeValueOf(p.objectType, this.points.get(p.id)?.type ?? null, value)
        try {
            await driver.writeProperty(p.device, p.objectType, p.instance, PROP.presentValue, wire, commandable ? this.config.writePriority : null, {
                priority: 'user',
            })
        } catch (e) {
            this.log('err', `#${p.device.deviceInstance} ${bacnetObjectLabel(p.objectType, p.instance)}: ${toErrorPayload(e).message}`)
            throw e
        }
        // Записанное — сразу перечитать
        this.nextAt = 0
    }

    private log(dir: 'tx' | 'rx' | 'err', text: string): void {
        this.traffic.push(dir, text)
        this.changed()
    }
}
