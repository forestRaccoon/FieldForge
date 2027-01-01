import {
    AppError,
    BENCH_OWNER_ID,
    getLinkResource,
    isBitArea,
    isReadOnlyArea,
    type BenchPoll,
    type BenchPollState,
    type BenchClientSession,
    type BenchSessionState,
    type ModbusArea,
} from '@core/models'
import { ModbusMaster, RtuChannel, TcpChannel, type ModbusChannel } from '@core/protocols/modbus'
import { toErrorPayload } from '@core/runtime/errors'
import { portClaims, type PortOwner } from '@core/runtime/portClaims'
import { sleep } from '@core/utils/time'
import { bytesToHex } from '@core/values'
import { TrafficRing } from './traffic'

/** Шаг планировщика опросов: правка опроса или запись подхватываются не позже чем через него. */
const TICK_MS = 50

export interface BenchWrite {
    unit: number
    area: ModbusArea
    address: number
    /** Слова регистров (0…65535) или один бит 0/1 для катушки. */
    values: number[]
    /** Один регистр — функцией 16, а не 06. */
    multiple: boolean
}

const EMPTY_POLL: BenchPollState = { values: null, at: null, error: null, tx: 0, err: 0, ms: null }

/** Опрос читает то же, что раньше: иначе прежние значения ему не принадлежат. */
const sameRange = (a: BenchPoll, b: BenchPoll) => a.unit === b.unit && a.area === b.area && a.start === b.start && a.count === b.count

/**
 * Подключение стенда (Modbus RTU или TCP): опросы по своим интервалам, запись по команде, журнал кадров.
 * COM-порт — через portClaims, как у линий проектов: проект может забрать его, стенд тогда отключается.
 */
export class BenchClient {
    private channel: ModbusChannel | null = null
    private master: ModbusMaster | null = null
    private loop: AbortController | null = null
    private claimed: string | null = null
    private connecting: Promise<void> | null = null
    private status: BenchSessionState['status'] = 'stopped'
    private error: string | null = null
    private takenBy: string | null = null
    private readonly polls = new Map<string, BenchPollState>()
    private readonly nextAt = new Map<string, number>()
    private readonly traffic = new TrafficRing()
    private unsubscribe: Array<() => void> = []

    constructor(
        public config: BenchClientSession,
        private readonly changed: () => void
    ) {}

    get connected(): boolean {
        return this.channel !== null
    }

    state(): BenchSessionState {
        return { status: this.status, error: this.error, takenBy: this.takenBy, polls: Object.fromEntries(this.polls) }
    }

    /** Строки журнала новее cursor. */
    trafficSince(cursor: number) {
        return this.traffic.since(cursor)
    }

    // ===========================================================================
    // СВЯЗЬ
    // ===========================================================================

    /** takeover — забрать COM-порт у проекта (там линия отключится). */
    connect(takeover: boolean): Promise<void> {
        this.connecting ??= this.doConnect(takeover).finally(() => {
            this.connecting = null
        })
        return this.connecting
    }

    private async doConnect(takeover: boolean): Promise<void> {
        if (this.channel) return
        const link = this.config.link
        if (link.kind === 'modbus-rtu') {
            const resource = getLinkResource(link.serial)!
            const owner = this.owner()
            if (takeover) await portClaims.takeOver(resource, owner)
            const holder = portClaims.claim(resource, owner, (taker) => this.yieldPort(taker))
            if (holder) {
                throw new AppError('port-busy', `Порт ${link.serial.port} занят проектом «${holder.projectName}»`, {
                    projectId: holder.projectId,
                    name: holder.projectName,
                })
            }
            this.claimed = resource
        }

        const channel =
            link.kind === 'modbus-rtu'
                ? new RtuChannel({
                      path: link.serial.port,
                      baudRate: link.serial.baudRate,
                      dataBits: link.serial.dataBits,
                      parity: link.serial.parity,
                      stopBits: link.serial.stopBits,
                      interFrameDelay: link.interFrameDelay,
                  })
                : new TcpChannel({ host: link.host, port: link.port, connectTimeout: Math.max(1000, this.config.timeoutMs) })
        this.unsubscribe = [
            channel.onStatusChange((s) => {
                this.status = s.state
                this.error = s.error
                this.changed()
            }),
            channel.onTraffic(({ dir, frame }) => this.log(dir, bytesToHex(frame))),
        ]
        this.channel = channel
        this.master = new ModbusMaster(channel, { timeout: this.config.timeoutMs, retries: this.config.retries })
        this.error = null
        this.takenBy = null
        for (const p of this.config.polls) this.nextAt.set(p.id, 0)
        // Порт не открылся — ошибка видна в состоянии, канал повторит открытие при следующем опросе
        await channel.start().catch(() => undefined)

        const loop = new AbortController()
        this.loop = loop
        void this.run(loop.signal)
    }

    async disconnect(): Promise<void> {
        this.loop?.abort()
        this.loop = null
        const channel = this.channel
        this.channel = null
        this.master?.rejectPending()
        this.master = null
        await channel?.dispose()
        for (const off of this.unsubscribe.splice(0)) off()
        if (this.claimed) portClaims.release(this.claimed, this.owner())
        this.claimed = null
        this.status = 'stopped'
        this.error = null
        this.changed()
    }

    private owner(): PortOwner {
        return { projectId: BENCH_OWNER_ID, projectName: 'Стенд связи', environmentId: this.config.id }
    }

    private async yieldPort(taker: PortOwner): Promise<void> {
        await this.disconnect()
        this.takenBy = taker.projectName
        this.changed()
    }

    // ===========================================================================
    // НАСТРОЙКИ
    // ===========================================================================

    /** Новые настройки: другой канал — переподключение, остальное — на ходу. */
    async apply(next: BenchClientSession): Promise<void> {
        const prev = this.config
        this.config = next
        const before = new Map(prev.polls.map((p) => [p.id, p]))
        for (const id of Array.from(this.polls.keys())) if (!next.polls.some((p) => p.id === id)) this.polls.delete(id)
        for (const p of next.polls) {
            const old = before.get(p.id)
            if (!old || !sameRange(old, p)) this.polls.delete(p.id)
            if (!old || JSON.stringify(old) !== JSON.stringify(p)) this.nextAt.set(p.id, 0)
        }

        if (this.channel && JSON.stringify(prev.link) !== JSON.stringify(next.link)) {
            await this.disconnect()
            // Новый порт занят — настройки всё равно сохраняются, причина видна в состоянии
            await this.connect(false).catch((e: unknown) => {
                this.error = toErrorPayload(e).message
            })
        } else {
            this.master?.setOptions({ timeout: next.timeoutMs, retries: next.retries })
            if (this.channel instanceof RtuChannel && next.link.kind === 'modbus-rtu') this.channel.setInterFrameDelay(next.link.interFrameDelay)
        }
        this.changed()
    }

    /** Счётчики опросов и журнал — с нуля. */
    reset(): void {
        for (const [id, s] of this.polls) this.polls.set(id, { ...s, tx: 0, err: 0 })
        this.traffic.clear()
        this.changed()
    }

    // ===========================================================================
    // ОПРОС И ЗАПИСЬ
    // ===========================================================================

    private async run(signal: AbortSignal): Promise<void> {
        while (!signal.aborted) {
            const poll = this.duePoll()
            if (!poll) {
                await sleep(TICK_MS)
                continue
            }
            this.nextAt.set(poll.id, Date.now() + poll.intervalMs)
            await this.poll(poll, signal)
        }
    }

    /** Самый просроченный включённый опрос. */
    private duePoll(): BenchPoll | null {
        const now = Date.now()
        let best: BenchPoll | null = null
        let bestAt = Infinity
        for (const p of this.config.polls) {
            const at = this.nextAt.get(p.id) ?? 0
            if (p.enabled && at <= now && at < bestAt) {
                best = p
                bestAt = at
            }
        }
        return best
    }

    private async poll(p: BenchPoll, signal: AbortSignal): Promise<void> {
        const master = this.master
        if (!master) return
        const started = Date.now()
        try {
            const values = await master.run({ priority: 'status', signal }, (s) =>
                isBitArea(p.area) ? s.readBits(p.unit, p.area, p.start, p.count) : s.readRegisters(p.unit, p.area, p.start, p.count)
            )
            if (!this.current(p)) return
            const prev = this.polls.get(p.id) ?? EMPTY_POLL
            this.polls.set(p.id, { values, at: Date.now(), error: null, tx: prev.tx + 1, err: prev.err, ms: Date.now() - started })
        } catch (e) {
            if (signal.aborted || !this.current(p)) return
            const prev = this.polls.get(p.id) ?? EMPTY_POLL
            const error = toErrorPayload(e)
            // Нет порта или соединения — одна строка в журнал, пока причина та же
            if (error.code !== 'link-failed' || prev.error?.message !== error.message) this.log('err', error.message)
            this.polls.set(p.id, { ...prev, at: Date.now(), error, tx: prev.tx + 1, err: prev.err + 1, ms: null })
        }
        this.changed()
    }

    /** Опрос не удалён и читает тот же диапазон — ответ, пришедший после правки, не записывается в новый. */
    private current(p: BenchPoll): boolean {
        const now = this.config.polls.find((x) => x.id === p.id)
        return now != null && sameRange(now, p)
    }

    async write(w: BenchWrite): Promise<void> {
        const master = this.master
        if (!master) throw new AppError('not-connected', 'Подключение не включено')
        if (isReadOnlyArea(w.area)) throw new AppError('bad-request', 'Эта область только для чтения')
        if (w.area === 'coil' && w.values.length !== 1) throw new AppError('bad-request', 'Катушка записывается по одной')
        try {
            await master.run({ priority: 'user' }, async (s) => {
                if (w.area === 'coil') await s.writeCoil(w.unit, w.address, w.values[0] !== 0)
                else if (w.values.length === 1 && !w.multiple) await s.writeRegister(w.unit, w.address, w.values[0])
                else await s.writeRegisters(w.unit, w.address, w.values)
            })
        } catch (e) {
            this.log('err', toErrorPayload(e).message)
            throw e
        }
        // Записанное — сразу перечитать
        const end = w.address + w.values.length - 1
        for (const p of this.config.polls) {
            if (p.unit === w.unit && p.area === w.area && p.start <= end && w.address <= p.start + p.count - 1) this.nextAt.set(p.id, 0)
        }
    }

    private log(dir: 'tx' | 'rx' | 'err', text: string): void {
        this.traffic.push(dir, text)
        this.changed()
    }
}
