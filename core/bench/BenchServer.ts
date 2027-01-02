import net from 'node:net'
import {
    AppError,
    BENCH_OWNER_ID,
    getLinkResource,
    isBitArea,
    type BenchPollState,
    type BenchServerSession,
    type BenchSessionState,
    type ParameterValue,
} from '@core/models'
import { SerialLink } from '@core/links'
import { profileRegistry } from '@core/profiles'
import { checkCrc } from '@core/protocols/modbus/crc16'
import { buildMbapFrame, buildRtuFrame, getRtuRequestLength, getRtuSilenceMs, MBAP_HEADER, MBAP_MAX_LENGTH, RTU_MAX_FRAME } from '@core/protocols/modbus/framing'
import { handleRequest, RegisterImage } from '@core/protocols/modbus/slave'
import { toErrorPayload } from '@core/runtime/errors'
import { portClaims, type PortOwner } from '@core/runtime/portClaims'
import { bytesToHex, concatBytes } from '@core/values'
import { SimDevice } from '@core/simulator/SimDevice'
import type { BenchWrite } from './BenchClient'
import { TrafficRing } from './traffic'

function listenError(e: unknown, port: number): string {
    const code = (e as NodeJS.ErrnoException).code
    if (code === 'EADDRINUSE') return `Порт ${port} уже занят другой программой`
    if (code === 'EACCES') return `Нет прав открыть порт ${port}`
    return (e as Error).message
}

/**
 * Сервер стенда (Modbus RTU на COM-порту или Modbus TCP): отвечает на запросы других устройств.
 * У каждого адреса свой образ регистров — таблицы и имитаторы по профилю; запрос к адресу без образа остаётся без ответа.
 */
export class BenchServer {
    private tcp: net.Server | null = null
    private readonly sockets = new Set<net.Socket>()
    private serial: SerialLink | null = null
    private rx: Uint8Array = new Uint8Array(0)
    private rxTimer: ReturnType<typeof setTimeout> | null = null
    private silenceMs = 2
    /** Последний ответ в COM-порт: адаптер без подавления эха вернёт его, и эхо 06 выглядит как новый запрос. */
    private lastTx: { frame: Uint8Array; at: number } | null = null
    private claimed: string | null = null
    private starting: Promise<void> | null = null
    private unsubscribe: Array<() => void> = []
    private status: BenchSessionState['status'] = 'stopped'
    private error: string | null = null
    private takenBy: string | null = null
    private requests = 0
    private exceptions = 0
    private images = new Map<number, RegisterImage>()
    private sims = new Map<string, SimDevice>()
    /** Профиль имитатора по адресу: смена модели на адресе — образ с нуля, иначе значения сохраняются. */
    private simProfiles = new Map<number, string>()
    /** Пересборки образов по очереди: последняя — по актуальным настройкам. */
    private ready: Promise<void>
    private readonly traffic = new TrafficRing()

    constructor(
        public config: BenchServerSession,
        private readonly changed: () => void
    ) {
        this.ready = this.rebuild()
    }

    state(): BenchSessionState {
        const polls: Record<string, BenchPollState> = {}
        for (const t of this.config.polls) {
            polls[t.id] = { values: this.images.get(t.unit)?.read(t.area, t.start, t.count) ?? null, at: null, error: null, tx: 0, err: 0, ms: null }
        }
        const devices: Record<string, Record<string, ParameterValue | null>> = {}
        for (const [id, sim] of this.sims) {
            const values: Record<string, ParameterValue | null> = {}
            for (const p of sim.profile.monitoring.parameters) if (sim.params.has(p.key)) values[p.key] = sim.get(p.key)
            devices[id] = values
        }
        return {
            status: this.status,
            error: this.error,
            takenBy: this.takenBy,
            polls,
            server: { clients: this.sockets.size, requests: this.requests, exceptions: this.exceptions },
            devices,
        }
    }

    trafficSince(cursor: number) {
        return this.traffic.since(cursor)
    }

    // ===========================================================================
    // ЗАПУСК И ОСТАНОВКА
    // ===========================================================================

    /** takeover — забрать COM-порт у проекта. */
    connect(takeover: boolean): Promise<void> {
        this.starting ??= this.start(takeover).finally(() => {
            this.starting = null
        })
        return this.starting
    }

    private async start(takeover: boolean): Promise<void> {
        if (this.tcp || this.serial) return
        await this.ready
        const link = this.config.link
        if (link.kind === 'modbus-tcp') {
            const server = net.createServer((socket) => this.accept(socket))
            const host = link.listen === 'local' ? '127.0.0.1' : '0.0.0.0'
            await new Promise<void>((resolve, reject) => {
                server.once('error', reject)
                server.listen(link.port, host, () => {
                    server.off('error', reject)
                    resolve()
                })
            }).catch((e: unknown) => {
                throw new AppError('link-failed', listenError(e, link.port))
            })
            server.on('error', (e) => this.fail(e.message))
            this.tcp = server
            this.log('info', `Слушает ${host}:${link.port}`)
        } else {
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
            const s = link.serial
            const serial = new SerialLink({ path: s.port, baudRate: s.baudRate, dataBits: s.dataBits, parity: s.parity, stopBits: s.stopBits })
            try {
                await serial.open()
            } catch (e) {
                portClaims.release(resource, owner)
                throw new AppError('link-failed', (e as Error).message)
            }
            this.claimed = resource
            this.silenceMs = getRtuSilenceMs(s)
            this.unsubscribe.push(
                serial.onData((chunk) => this.onSerial(chunk)),
                serial.onClose((e) => this.fail(e.message))
            )
            this.serial = serial
            this.log('info', `Открыт ${serial.describe()}`)
        }
        this.status = 'connected'
        this.error = null
        this.takenBy = null
        this.changed()
    }

    async disconnect(): Promise<void> {
        const tcp = this.tcp
        const serial = this.serial
        this.tcp = null
        this.serial = null
        for (const socket of this.sockets) socket.destroy()
        this.sockets.clear()
        if (this.rxTimer) clearTimeout(this.rxTimer)
        this.rx = new Uint8Array(0)
        for (const off of this.unsubscribe.splice(0)) off()
        if (tcp) await new Promise<void>((resolve) => tcp.close(() => resolve()))
        await serial?.close()
        if (this.claimed) portClaims.release(this.claimed, this.owner())
        this.claimed = null
        if (tcp || serial) this.log('info', 'Остановлен')
        this.status = 'stopped'
        this.error = null
        this.changed()
    }

    /** Порт отвалился (выдернут адаптер) или сервер TCP упал: останавливаемся с причиной. */
    private fail(message: string): void {
        this.log('err', message)
        void this.disconnect().then(() => {
            this.status = 'error'
            this.error = message
            this.changed()
        })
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
    // НАСТРОЙКИ И ОБРАЗЫ РЕГИСТРОВ
    // ===========================================================================

    async apply(next: BenchServerSession): Promise<void> {
        const prev = this.config
        this.config = next
        this.ready = this.ready.then(() => this.rebuild())
        await this.ready
        if ((this.tcp || this.serial) && JSON.stringify(prev.link) !== JSON.stringify(next.link)) {
            await this.disconnect()
            // Новый порт занят — настройки всё равно сохраняются, причина видна в состоянии
            await this.connect(false).catch((e: unknown) => {
                this.error = toErrorPayload(e).message
            })
        }
        this.changed()
    }

    /** Образы по настройкам: имитаторы из профилей, таблицы поверх; прежние значения переносятся. */
    private async rebuild(): Promise<void> {
        const images = new Map<number, RegisterImage>()
        const sims = new Map<string, SimDevice>()
        const profiles = new Map<number, string>()
        const imageOf = (unit: number) => {
            let image = images.get(unit)
            if (!image) images.set(unit, (image = new RegisterImage()))
            return image
        }
        for (const d of this.config.devices) {
            const profile = await profileRegistry.getOrLoad(d.profile)
            if (!profile) {
                this.log('err', `Профиль ${d.profile} не найден — адрес ${d.unit} не отвечает`)
                continue
            }
            sims.set(d.id, new SimDevice(profile, imageOf(d.unit)))
            profiles.set(d.unit, d.profile)
        }
        for (const t of this.config.polls) imageOf(t.unit).define(t.area, t.start, t.count)
        for (const [unit, image] of images) {
            const old = this.images.get(unit)
            if (old && this.simProfiles.get(unit) === profiles.get(unit)) image.copyFrom(old)
        }
        this.images = images
        this.sims = sims
        this.simProfiles = profiles
        for (const d of this.config.devices) sims.get(d.id)?.applyStatus(d.running, d.fault)
        this.changed()
    }

    /** Значение из окна: регистры или биты таблицы (любая область — сервер хозяин своих данных). */
    async write(w: BenchWrite): Promise<void> {
        await this.ready
        const values = isBitArea(w.area) ? w.values.map((v) => (v ? 1 : 0)) : w.values
        if (!this.images.get(w.unit)?.write(w.area, w.address, values)) throw new AppError('bad-request', 'Таких адресов на сервере нет')
        this.changed()
    }

    /** Параметр имитатора в единицах профиля (частота, ток…). */
    async setParameter(deviceId: string, key: string, value: ParameterValue): Promise<void> {
        await this.ready
        const sim = this.sims.get(deviceId)
        if (!sim?.params.has(key)) throw new AppError('not-found', 'Параметр имитатора не найден', { key })
        try {
            sim.set(key, value)
        } catch (e) {
            throw new AppError('bad-request', (e as Error).message)
        }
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

    /** Ответ на PDU; null — молчим (нет такого адреса или широковещательная запись). */
    private handle(unit: number, pdu: Uint8Array, rtu: boolean): Uint8Array | null {
        if (rtu && unit === 0) {
            // Широковещательная запись: выполняют все, не отвечает никто
            for (const image of this.images.values()) handleRequest(image, pdu)
            this.changed()
            return null
        }
        // Modbus TCP: адрес 0 или 255 при одном устройстве — ему (так шлют многие клиенты TCP)
        const image = this.images.get(unit) ?? (!rtu && (unit === 0 || unit === 255) && this.images.size === 1 ? [...this.images.values()][0] : undefined)
        if (!image) return null
        this.requests++
        const reply = handleRequest(image, pdu).pdu
        if (reply[0] & 0x80) this.exceptions++
        this.changed()
        return reply
    }

    private accept(socket: net.Socket): void {
        const peer = `${socket.remoteAddress}:${socket.remotePort}`
        this.sockets.add(socket)
        this.log('info', `${peer} подключился`)
        let buf: Uint8Array = new Uint8Array(0)
        socket.on('error', () => undefined)
        socket.on('close', () => {
            if (!this.sockets.delete(socket)) return
            this.log('info', `${peer} отключился`)
        })
        socket.on('data', (chunk) => {
            buf = concatBytes([buf, chunk])
            while (buf.length >= MBAP_HEADER) {
                const length = (buf[4] << 8) | buf[5]
                if (buf[2] !== 0 || buf[3] !== 0 || length < 2 || length > MBAP_MAX_LENGTH) {
                    this.log('err', `${peer}: не кадр Modbus TCP — соединение закрыто`)
                    socket.destroy()
                    return
                }
                if (buf.length < 6 + length) return
                const frame = buf.subarray(0, 6 + length)
                buf = buf.slice(6 + length)
                this.log('rx', bytesToHex(frame))
                const reply = this.handle(frame[6], frame.subarray(MBAP_HEADER), false)
                if (!reply) continue
                const out = buildMbapFrame((frame[0] << 8) | frame[1], frame[6], reply)
                this.log('tx', bytesToHex(out))
                socket.write(out)
            }
        })
    }

    private onSerial(chunk: Uint8Array): void {
        this.rx = concatBytes([this.rx, chunk])
        // Тишина на линии — кадр закончился: недособранное отбрасывается
        if (this.rxTimer) clearTimeout(this.rxTimer)
        this.rxTimer = setTimeout(() => (this.rx = new Uint8Array(0)), Math.max(50, this.silenceMs * 4))
        for (;;) {
            const length = getRtuRequestLength(this.rx)
            if (length === null) return
            // Чужой ответ на линии или помеха: сдвиг на байт, пока не найдётся кадр с верной CRC
            if (length < 0 || length > RTU_MAX_FRAME || (this.rx.length >= length && !checkCrc(this.rx.subarray(0, length)))) {
                this.rx = this.rx.slice(1)
                continue
            }
            if (this.rx.length < length) return
            const frame = this.rx.slice(0, length)
            this.rx = this.rx.slice(length)
            const echo = this.lastTx
            if (echo && Date.now() - echo.at < 500 && echo.frame.length === frame.length && echo.frame.every((b, i) => b === frame[i])) {
                this.lastTx = null
                continue
            }
            this.log('rx', bytesToHex(frame))
            const reply = this.handle(frame[0], frame.subarray(1, length - 2), true)
            if (!reply || !this.serial) continue
            const out = buildRtuFrame(frame[0], reply)
            this.log('tx', bytesToHex(out))
            this.lastTx = { frame: out, at: Date.now() }
            this.serial.write(out).catch((e: unknown) => this.log('err', (e as Error).message))
        }
    }

    private log(dir: 'tx' | 'rx' | 'err' | 'info', text: string): void {
        this.traffic.push(dir, text)
        this.changed()
    }
}
