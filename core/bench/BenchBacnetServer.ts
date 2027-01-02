import { AppError, type BenchBacnetServerSession, type BenchBacnetSimState, type BenchSessionState } from '@core/models'
import { UdpLink, type DatagramEndpoint } from '@core/links'
import { profileRegistry } from '@core/profiles'
import { apduIAm, decodeFrame, encodeIAmRouter, encodeServerFrame, type BacnetRoute, type NpduSource } from '@core/protocols/bacnet/encoding'
import { toErrorPayload } from '@core/runtime/errors'
import { BacnetSim } from '@core/simulator/BacnetSim'
import { bytesToHex } from '@core/values'
import { TrafficRing } from './traffic'

const macOf = (instance: number) => Uint8Array.from([(instance >> 16) & 0xff, (instance >> 8) & 0xff, instance & 0xff])
const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i])

/**
 * Сервер BACnet/IP стенда: устройства-имитаторы отвечают на Who-Is, ReadProperty и WriteProperty (presentValue
 * с приоритетом, NULL — снять). Одно устройство — напрямую; несколько — из сети network за «маршрутизатором» стенда
 * (MAC — instance в 3 байтах), как MS/TP за IP-шлюзом. Ответы — адресно тому, кто спросил.
 * shortcut: без ReadPropertyMultiple, COV и сегментации — клиенты переходят на ReadProperty; добавить, если понадобится SCADA с RPM.
 */
export class BenchBacnetServer {
    private link: UdpLink | null = null
    private starting: Promise<void> | null = null
    private unsubscribe: Array<() => void> = []
    private status: BenchSessionState['status'] = 'stopped'
    private error: string | null = null
    private requests = 0
    private exceptions = 0
    private sims = new Map<string, BacnetSim>()
    /** Устройства, профиль которых не найден: в состоянии — без модели и объектов. */
    private missing: string[] = []
    /** Пересборки по очереди: последняя — по актуальным настройкам. */
    private ready: Promise<void>
    private readonly traffic = new TrafficRing()

    constructor(
        public config: BenchBacnetServerSession,
        private readonly changed: () => void
    ) {
        this.ready = this.rebuild()
    }

    state(): BenchSessionState {
        const bacnetDevices: Record<string, BenchBacnetSimState> = {}
        for (const id of this.missing) bacnetDevices[id] = { model: null, hasStatus: false, objects: [] }
        for (const [id, sim] of this.sims) {
            bacnetDevices[id] = {
                model: sim.profile ? `${sim.profile.vendor} ${sim.profile.model}` : null,
                hasStatus: Boolean(sim.profile?.status),
                objects: sim.states(),
            }
        }
        return {
            status: this.status,
            error: this.error,
            takenBy: null,
            polls: {},
            server: { clients: 0, requests: this.requests, exceptions: this.exceptions },
            bacnetDevices,
        }
    }

    trafficSince(cursor: number) {
        return this.traffic.since(cursor)
    }

    // ===========================================================================
    // ЗАПУСК И ОСТАНОВКА
    // ===========================================================================

    connect(): Promise<void> {
        this.starting ??= this.start().finally(() => {
            this.starting = null
        })
        return this.starting
    }

    private async start(): Promise<void> {
        if (this.link) return
        await this.ready
        const port = this.config.link.port
        // Порт только наш: иначе адресные запросы ОС отдаёт то нам, то другой программе на том же порту
        const link = new UdpLink({ localPort: port, broadcast: true, exclusive: true })
        try {
            await link.open()
        } catch (e) {
            const message = toErrorPayload(e).message
            throw new AppError('link-failed', /EADDRINUSE/.test(message) ? `UDP-порт ${port} уже занят: другой программой или подключением BACnet/IP проекта или стенда` : message)
        }
        this.unsubscribe = [link.onMessage((data, from) => this.onDatagram(data, from)), link.onClose((e) => this.fail(e.message))]
        this.link = link
        this.status = 'connected'
        this.error = null
        this.log('info', `Слушает UDP ${port}`)
    }

    async disconnect(): Promise<void> {
        const link = this.link
        this.link = null
        for (const off of this.unsubscribe.splice(0)) off()
        await link?.close()
        if (link) this.log('info', 'Остановлен')
        this.status = 'stopped'
        this.error = null
        this.changed()
    }

    private fail(message: string): void {
        this.log('err', message)
        void this.disconnect().then(() => {
            this.status = 'error'
            this.error = message
            this.changed()
        })
    }

    // ===========================================================================
    // НАСТРОЙКИ И ЗНАЧЕНИЯ
    // ===========================================================================

    async apply(next: BenchBacnetServerSession): Promise<void> {
        const prev = this.config
        this.config = next
        this.ready = this.ready.then(() => this.rebuild())
        await this.ready
        if (this.link && prev.link.port !== next.link.port) {
            await this.disconnect()
            // Новый порт занят — настройки всё равно сохраняются, причина видна в состоянии
            await this.connect().catch((e: unknown) => {
                this.error = toErrorPayload(e).message
            })
        }
        this.changed()
    }

    private async rebuild(): Promise<void> {
        const sims = new Map<string, BacnetSim>()
        const missing: string[] = []
        for (const d of this.config.devices) {
            const profile = d.profile ? await profileRegistry.getOrLoad(d.profile) : null
            if (d.profile && !profile) {
                this.log('err', `Профиль ${d.profile} не найден — устройство #${d.instance} не отвечает`)
                missing.push(d.id)
                continue
            }
            const sim = new BacnetSim(d, profile)
            const old = this.sims.get(d.id)
            if (old && old.config.profile === d.profile) sim.copyValues(old)
            sim.applyStatus(d.running, d.fault)
            sims.set(d.id, sim)
        }
        this.sims = sims
        this.missing = missing
        this.changed()
    }

    /** Значение объекта из окна. */
    async setObject(deviceId: string, objectType: number, instance: number, value: number): Promise<void> {
        await this.ready
        const sim = this.sims.get(deviceId)
        if (!sim) throw new AppError('not-found', 'Объект имитатора не найден')
        sim.setObject(objectType, instance, value)
        this.changed()
    }

    reset(): void {
        this.requests = 0
        this.exceptions = 0
        this.traffic.clear()
        this.changed()
    }

    // ===========================================================================
    // ЗАПРОСЫ
    // ===========================================================================

    private onDatagram(data: Uint8Array, from: DatagramEndpoint): void {
        this.log('rx', `${from.host}:${from.port}  ${bytesToHex(data)}`)
        let frame
        try {
            frame = decodeFrame(data)
        } catch {
            return
        }
        if (!frame) return
        const { apdu, source, destination } = frame
        const routed = this.sims.size > 1
        // Спросили из-за чужого маршрутизатора — отвечаем туда же
        const back: BacnetRoute | undefined = source ?? undefined
        if (apdu.type === 'network') {
            // Who-Is-Router-To-Network (без сети или с нашей): маршрутизатор в сеть имитаторов — стенд
            const asked = apdu.payload.length >= 2 ? (apdu.payload[0] << 8) | apdu.payload[1] : null
            if (routed && apdu.messageType === 0x00 && (asked === null || asked === this.config.network)) this.send(encodeIAmRouter(this.config.network, back), from)
            return
        }
        const targets = this.targets(destination, routed)
        if (apdu.type === 'who-is') {
            for (const sim of targets) {
                const i = sim.config.instance
                if (apdu.range && (i < apdu.range[0] || i > apdu.range[1])) continue
                this.send(encodeServerFrame(apduIAm(i, sim.vendorId), this.routeOf(sim, routed), back), from)
            }
            return
        }
        // Подтверждаемый запрос — одному устройству: по DADR или единственному напрямую, не рассылкой
        if (apdu.type !== 'confirmed-request' || targets.length !== 1 || destination?.mac.length === 0) return
        const sim = targets[0]
        this.requests++
        const reply = sim.handle(apdu, (text) => this.log('info', text))
        if (reply[0] >> 4 > 3) this.exceptions++
        this.send(encodeServerFrame(reply, this.routeOf(sim, routed), back), from)
    }

    /** Кому адресован кадр. Без DNET отвечают все (имитаторы за маршрутизатором — тоже, так их проще найти). */
    private targets(destination: NpduSource | null, routed: boolean): BacnetSim[] {
        const all = [...this.sims.values()]
        if (!destination || destination.network === 0xffff) return all
        if (!routed || destination.network !== this.config.network) return []
        if (destination.mac.length === 0) return all
        return all.filter((s) => sameBytes(macOf(s.config.instance), destination.mac))
    }

    private routeOf(sim: BacnetSim, routed: boolean): BacnetRoute | undefined {
        return routed ? { network: this.config.network, mac: macOf(sim.config.instance) } : undefined
    }

    private send(frame: Uint8Array, to: DatagramEndpoint): void {
        const link = this.link
        if (!link) return
        this.log('tx', `${to.host}:${to.port}  ${bytesToHex(frame)}`)
        link.send(frame, to).catch((e: unknown) => this.log('err', toErrorPayload(e).message))
    }

    private log(dir: 'tx' | 'rx' | 'err' | 'info', text: string): void {
        this.traffic.push(dir, text)
        this.changed()
    }
}
