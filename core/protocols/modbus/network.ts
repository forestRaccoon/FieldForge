import {
    getDeviceTcpPort,
    parseDeviceAddress,
    type DeviceAddress,
    type ModbusRtuEnvironment,
    type ModbusTcpEnvironment,
    type ProjectEnvironment,
} from '@core/models'
import type { VirtualLinks } from '@core/links'
import { Listeners } from '@core/utils/listeners'
import { LinkStats, type LinkStatsSnapshot } from '../diagnostics'
import { ProtocolError, closedError } from '../errors'
import type { DriverStatus, EndpointStatus } from '../types'
import { RtuChannel, TcpChannel } from './channel'
import { ModbusMaster } from './master'

export type ModbusEnvironment = ModbusRtuEnvironment | ModbusTcpEnvironment

export function isModbusEnvironment(env: ProjectEnvironment): env is ModbusEnvironment {
    return env.kind === 'modbus-rtu' || env.kind === 'modbus-tcp'
}

/** slaveId (RTU) или unitId (TCP). */
export function getModbusUnit(address: DeviceAddress): number {
    if ('slaveId' in address) return address.slaveId
    if ('unitId' in address) return address.unitId
    throw new ProtocolError('unsupported', 'Адрес не является адресом Modbus')
}

export interface MasterHandle {
    master: ModbusMaster
    release(): void
}

export interface ModbusNetwork {
    start(): Promise<void>
    stop(): Promise<void>
    dispose(): Promise<void>
    /** persistent — соединение устройства проекта; иначе временное (скан, опознание). */
    acquire(address: DeviceAddress, persistent: boolean): MasterHandle
    /** TCP: закрыть постоянные соединения, которых нет в списке. */
    retain(addresses: DeviceAddress[]): Promise<void>
    /** Применить таймауты и повторы без переоткрытия канала. */
    applyEnvironment(env: ProjectEnvironment): void
    getStatus(): DriverStatus
    onStatusChange(listener: (status: DriverStatus) => void): () => void
    /** Счётчики обмена с устройством по адресу; null — обменов не было. */
    getDiagnostics(address: DeviceAddress): LinkStatsSnapshot | null
    readonly stats: LinkStats
}

export function createModbusNetwork(env: ModbusEnvironment, links?: VirtualLinks): ModbusNetwork {
    return env.kind === 'modbus-rtu' ? new RtuNetwork(env, links) : new TcpNetwork(env, links)
}

// =============================================================================
// RTU: один канал и один мастер на шину
// =============================================================================

class RtuNetwork implements ModbusNetwork {
    readonly stats = new LinkStats()
    private readonly channel: RtuChannel
    private readonly master: ModbusMaster
    private readonly listeners = new Listeners<DriverStatus>()
    private readonly unsubscribe: () => void

    constructor(env: ModbusRtuEnvironment, links?: VirtualLinks) {
        this.channel = new RtuChannel(
            {
                path: env.link.port,
                baudRate: env.link.baudRate,
                dataBits: env.link.dataBits,
                parity: env.link.parity,
                stopBits: env.link.stopBits,
                interFrameDelay: env.protocol.interFrameDelay,
            },
            links?.serial()
        )
        this.master = new ModbusMaster(this.channel, { timeout: env.protocol.timeout, retries: env.protocol.retries }, this.stats)
        this.unsubscribe = this.channel.onStatusChange(() => this.listeners.emit(this.getStatus()))
    }

    async start(): Promise<void> {
        try {
            await this.channel.start()
        } catch {
            // Ошибка видна в getStatus; канал повторит открытие при следующем запросе
        }
    }

    async stop(): Promise<void> {
        this.master.rejectPending(closedError())
        await this.channel.stop()
    }

    async dispose(): Promise<void> {
        await this.stop()
        this.unsubscribe()
        await this.channel.dispose()
        this.listeners.clear()
    }

    acquire(address: DeviceAddress): MasterHandle {
        if (!parseDeviceAddress('modbus-rtu', address)) {
            throw new ProtocolError('unsupported', 'Адрес не подходит для Modbus RTU')
        }
        return { master: this.master, release: () => undefined }
    }

    async retain(): Promise<void> {}

    applyEnvironment(env: ProjectEnvironment): void {
        if (env.kind !== 'modbus-rtu') return
        this.master.setOptions({ timeout: env.protocol.timeout, retries: env.protocol.retries })
        this.channel.setInterFrameDelay(env.protocol.interFrameDelay)
    }

    getStatus(): DriverStatus {
        const s = this.channel.getStatus()
        return { state: s.state, error: s.error, description: this.channel.describe(), endpoints: [] }
    }

    onStatusChange(listener: (status: DriverStatus) => void): () => void {
        return this.listeners.add(listener)
    }

    getDiagnostics(address: DeviceAddress): LinkStatsSnapshot | null {
        return this.stats.get(String(getModbusUnit(address)))
    }
}

// =============================================================================
// TCP: пул соединений по host:port
// =============================================================================

interface Endpoint {
    key: string
    channel: TcpChannel
    master: ModbusMaster
    refs: number
    persistent: boolean
    unsubscribe: () => void
}

class TcpNetwork implements ModbusNetwork {
    readonly stats = new LinkStats()
    private readonly endpoints = new Map<string, Endpoint>()
    private readonly listeners = new Listeners<DriverStatus>()
    private running = false

    constructor(
        private env: ModbusTcpEnvironment,
        private readonly links?: VirtualLinks
    ) {}

    async start(): Promise<void> {
        this.running = true
        for (const ep of this.endpoints.values()) ep.channel.enable()
        this.emit()
    }

    async stop(): Promise<void> {
        this.running = false
        await Promise.all(
            Array.from(this.endpoints.values(), async (ep) => {
                ep.master.rejectPending(closedError())
                await ep.channel.stop()
            })
        )
        this.emit()
    }

    async dispose(): Promise<void> {
        this.running = false
        await Promise.all(Array.from(this.endpoints.values(), (ep) => this.disposeEndpoint(ep)))
        this.listeners.clear()
    }

    acquire(address: DeviceAddress, persistent: boolean): MasterHandle {
        const a = parseDeviceAddress('modbus-tcp', address)
        if (!a) throw new ProtocolError('unsupported', 'Адрес не подходит для Modbus TCP')
        const port = getDeviceTcpPort(a, this.env)
        const key = `${a.host}:${port}`

        let ep = this.endpoints.get(key)
        if (!ep) {
            ep = this.createEndpoint(key, a.host, port)
            this.endpoints.set(key, ep)
        }
        ep.refs++
        if (persistent && !ep.persistent) {
            ep.persistent = true
            this.emit()
        }

        const endpoint = ep
        let released = false
        return {
            master: endpoint.master,
            release: () => {
                if (released) return
                released = true
                endpoint.refs--
                if (endpoint.refs <= 0 && !endpoint.persistent) void this.disposeEndpoint(endpoint)
            },
        }
    }

    async retain(addresses: DeviceAddress[]): Promise<void> {
        const keep = new Set<string>()
        for (const address of addresses) {
            const a = parseDeviceAddress('modbus-tcp', address)
            if (a) keep.add(`${a.host}:${getDeviceTcpPort(a, this.env)}`)
        }
        const dropped: Endpoint[] = []
        for (const ep of this.endpoints.values()) {
            if (!ep.persistent || keep.has(ep.key)) continue
            ep.persistent = false
            if (ep.refs <= 0) dropped.push(ep)
        }
        await Promise.all(dropped.map((ep) => this.disposeEndpoint(ep)))
        this.emit()
    }

    applyEnvironment(env: ProjectEnvironment): void {
        if (env.kind !== 'modbus-tcp') return
        this.env = env
        for (const ep of this.endpoints.values()) {
            ep.master.setOptions({ timeout: env.protocol.timeout, retries: env.protocol.retries })
        }
    }

    getStatus(): DriverStatus {
        const description = `tcp: ${this.env.link.network}`
        const endpoints: EndpointStatus[] = Array.from(this.endpoints.values())
            .filter((ep) => ep.persistent)
            .map((ep) => ({ endpoint: ep.key, ...ep.channel.getStatus() }))

        if (!this.running) return { state: 'stopped', error: null, description, endpoints }

        const failed = endpoints.filter((e) => e.state === 'error')
        const state =
            endpoints.length > 0 && failed.length === endpoints.length
                ? 'error'
                : endpoints.some((e) => e.state === 'connecting')
                    ? 'connecting'
                    : 'connected'
        return { state, error: failed[0]?.error ?? null, description, endpoints }
    }

    onStatusChange(listener: (status: DriverStatus) => void): () => void {
        return this.listeners.add(listener)
    }

    getDiagnostics(address: DeviceAddress): LinkStatsSnapshot | null {
        const a = parseDeviceAddress('modbus-tcp', address)
        return a ? this.stats.get(`${a.host}:${getDeviceTcpPort(a, this.env)}/${a.unitId}`) : null
    }

    private createEndpoint(key: string, host: string, port: number): Endpoint {
        const channel = new TcpChannel({ host, port, connectTimeout: this.env.protocol.connectTimeout }, this.links?.tcp(host, port))
        if (this.running) channel.enable()
        const master = new ModbusMaster(
            channel,
            { timeout: this.env.protocol.timeout, retries: this.env.protocol.retries },
            this.stats,
            (unit) => `${key}/${unit}`
        )
        const ep: Endpoint = { key, channel, master, refs: 0, persistent: false, unsubscribe: () => undefined }
        ep.unsubscribe = channel.onStatusChange(() => {
            if (ep.persistent) this.emit()
        })
        return ep
    }

    private async disposeEndpoint(ep: Endpoint): Promise<void> {
        if (this.endpoints.get(ep.key) === ep) this.endpoints.delete(ep.key)
        ep.unsubscribe()
        ep.master.rejectPending(closedError())
        await ep.channel.dispose()
    }

    private emit(): void {
        this.listeners.emit(this.getStatus())
    }
}