import {
    AppError,
    describeLink,
    getDeviceAddressKey,
    getLinkResource,
    hasFamilyAddress,
    isReadable,
    type DeviceAddress,
    type ProfileParameter,
    type AttachedDevice,
    type Profile,
    type ProjectEnvironment,
} from '@core/models'
import type { VirtualLinks } from '@core/links'
import { createProtocolDriver } from '@core/protocols/catalog'
import type { LinkStatsSnapshot, ProtocolDriver, ScanCallbacks, ScanFound } from '@core/protocols'
import { createLogger } from '@core/utils/logger'
import { DeviceRuntime, type DeviceContext } from './DeviceRuntime'
import { PeriodicLoop } from './loop'
import { portClaims, type PortOwner } from './portClaims'
import { diffDevices, diffEnvironment } from './reconcile'
import type { ConnectionInfo, DeviceLiveState, LiveValue, PortHolder, RuntimeEvent, WatchTarget } from './types'

const log = createLogger('EnvironmentRuntime')

/** Как часто счётчики обмена уходят в окно (если был обмен). */
const DIAGNOSTICS_MS = 2000

export function notConnectedError(): AppError {
    return new AppError('not-connected', 'Связь с оборудованием отключена')
}

/** События от окружения наружу (в ProjectRuntime). */
export interface EnvironmentContext {
    emit(event: RuntimeEvent): void
    onConfigValueChanged(): void
    /** Проект линии: кто держит порт — видно в других проектах. */
    project(): { projectId: string; projectName: string }
}

function toHolder(owner: PortOwner | null): PortHolder | null {
    return owner ? { projectId: owner.projectId, projectName: owner.projectName } : null
}

/**
 * Одно окружение: драйвер протокола, устройства, опрос статуса, авто-обновление вкладки, сканирование.
 * Все обмены идут через очередь драйвера — циклы и действия пользователя не сталкиваются на шине.
 */
export class EnvironmentRuntime {
    env: ProjectEnvironment
    driver: ProtocolDriver
    enabled = false
    scanning = false
    watch: WatchTarget | null = null

    private readonly devices = new Map<string, DeviceRuntime>()
    private unsubscribeDriver: () => void
    private unsubscribeEvents: (() => void) | null = null
    private readonly unsubscribeRelease: () => void
    private readonly statusLoop: PeriodicLoop
    private readonly watchLoop: PeriodicLoop
    /** Порт (COM, CAN), который держит эта линия. */
    private claimed: string | null = null
    /** Линия включена, но порт держит другой проект — ждём освобождения. */
    private busy: PortOwner | null = null
    /** Порт забрал другой проект — линия отключена. */
    private takenBy: PortOwner | null = null
    private connecting: Promise<void> | null = null
    private diagnosticsTimer: ReturnType<typeof setInterval> | null = null
    private diagnosticsVersion = -1

    constructor(
        env: ProjectEnvironment,
        devices: AttachedDevice[],
        private readonly ctx: EnvironmentContext,
        private readonly lookupProfile: (key: string | null) => Profile | null,
        /** Имитация: каналы в памяти, порт ПК не занимается. */
        private readonly links?: VirtualLinks
    ) {
        this.env = env
        // Бросает protocol-unsupported, если драйвера для вида окружения ещё нет
        this.driver = createProtocolDriver(env, links)
        this.unsubscribeDriver = this.driver.onStatusChange(() => this.emitConnection())
        this.subscribeDeviceEvents()
        for (const d of devices) this.devices.set(d.id, this.createDevice(d))

        this.statusLoop = new PeriodicLoop('status', (s) => this.pollStatuses(s), () => this.env.protocol.statusIntervalMs)
        this.watchLoop = new PeriodicLoop('watch', (s) => this.pollWatch(s), () => this.env.protocol.watchIntervalMs)

        // Порт освободился — ждущая линия подключается сама
        this.unsubscribeRelease = portClaims.onRelease((resource) => {
            if (!this.enabled || !this.busy || resource !== getLinkResource(this.env.link)) return
            void this.connect().catch((e) => log.warn(`${describeLink(this.env.link)} не подключена: ${(e as Error).message}`))
        })
    }

    // ===========================================================================
    // СВЯЗЬ
    // ===========================================================================

    getConnection(): ConnectionInfo {
        return {
            ...this.driver.getStatus(),
            enabled: this.enabled,
            scanning: this.scanning,
            available: true,
            busy: toHolder(this.busy),
            takenBy: toHolder(this.takenBy),
        }
    }

    /** Включена и порт за ней: можно обмениваться. */
    get connected(): boolean {
        return this.enabled && this.busy === null
    }

    requireConnected(): void {
        if (this.busy) {
            throw new AppError('port-busy', `${describeLink(this.env.link)} занят проектом «${this.busy.projectName}»`, {
                projectId: this.busy.projectId,
            })
        }
        if (!this.enabled) throw notConnectedError()
    }

    /** takeover — забрать порт у другого проекта (там линия отключится). */
    connect(options: { takeover?: boolean } = {}): Promise<void> {
        this.connecting ??= this.doConnect(options.takeover === true).finally(() => {
            this.connecting = null
        })
        return this.connecting
    }

    private async doConnect(takeover: boolean): Promise<void> {
        if (this.connected) return
        this.enabled = true
        this.takenBy = null
        if (await this.acquirePort(takeover)) {
            await this.driver.start()
            this.statusLoop.start()
            if (this.watch) this.watchLoop.start()
            this.diagnosticsTimer ??= setInterval(() => {
                if (this.driver.diagnosticsVersion !== this.diagnosticsVersion) this.emitDiagnostics()
            }, DIAGNOSTICS_MS)
        }
        this.emitConnection()
    }

    async disconnect(): Promise<void> {
        if (!this.enabled) {
            // Порт забрал другой проект: «Отключить» убирает напоминание об этом
            if (this.takenBy) {
                this.takenBy = null
                this.emitConnection()
            }
            return
        }
        this.enabled = false
        if (this.busy) {
            // Драйвер не запускался — порт ждали
            this.busy = null
            this.emitConnection()
            return
        }
        this.statusLoop.stop()
        this.setWatch(null)
        await this.driver.stop()
        this.releasePort()
        this.stopDiagnostics()
        for (const dev of this.devices.values()) dev.markDisconnected()
        this.emitConnection()
    }

    async dispose(): Promise<void> {
        this.statusLoop.stop()
        this.watchLoop.stop()
        this.stopDiagnostics()
        this.unsubscribeDriver()
        this.unsubscribeEvents?.()
        this.unsubscribeRelease()
        await this.driver.dispose()
        this.releasePort()
    }

    /** Порт свободен или уже наш — true; держит другой проект — линия ждёт (busy). */
    private async acquirePort(takeover: boolean): Promise<boolean> {
        const resource = getLinkResource(this.env.link)
        if (!resource || this.links) return true
        const owner = this.portOwner()
        if (takeover) await portClaims.takeOver(resource, owner)
        this.busy = portClaims.claim(resource, owner, (taker) => this.yieldPort(taker))
        if (this.busy) return false
        this.claimed = resource
        return true
    }

    private releasePort(): void {
        if (this.claimed) portClaims.release(this.claimed, this.portOwner())
        this.claimed = null
    }

    /** Порт забрал другой проект: линия отключается и помнит, кто забрал. */
    private async yieldPort(taker: PortOwner): Promise<void> {
        await this.disconnect()
        this.takenBy = taker
        this.emitConnection()
        log.info(`${describeLink(this.env.link)}: порт забрал проект «${taker.projectName}»`)
    }

    private portOwner(): PortOwner {
        return { ...this.ctx.project(), environmentId: this.env.id }
    }

    // ===========================================================================
    // ИЗМЕНЕНИЯ ПРОЕКТА
    // ===========================================================================

    async applyEnvironment(next: ProjectEnvironment): Promise<void> {
        const diff = diffEnvironment(this.env, next)
        this.env = next
        for (const dev of this.devices.values()) dev.setEnvironment(next)

        if (!diff.linkChanged) {
            if (diff.protocolChanged) this.driver.applySettings(next)
            return
        }

        // Сменился канал (порт, скорость, подсеть) — драйвер пересоздаётся, порт прежнего канала освобождается
        const wasEnabled = this.enabled
        this.statusLoop.stop()
        this.watchLoop.stop()
        this.unsubscribeDriver()
        this.unsubscribeEvents?.()
        await this.driver.dispose()
        this.releasePort()
        this.busy = null

        this.driver = createProtocolDriver(next, this.links)
        this.unsubscribeDriver = this.driver.onStatusChange(() => this.emitConnection())
        this.subscribeDeviceEvents()
        for (const dev of this.devices.values()) dev.markDisconnected()

        if (wasEnabled && (await this.acquirePort(false))) {
            await this.driver.start()
            this.statusLoop.start()
            if (this.watch) this.watchLoop.start()
        }
        this.emitConnection()
        log.info(`Канал пересоздан: ${this.driver.getStatus().description}`)
    }

    async applyDevices(prev: AttachedDevice[], next: AttachedDevice[]): Promise<void> {
        const diff = diffDevices(prev, next)

        for (const id of diff.removed) {
            this.devices.delete(id)
            if (this.watch?.deviceId === id) this.setWatch(null)
        }

        for (const d of diff.added) {
            const dev = this.createDevice(d)
            this.devices.set(d.id, dev)
            this.ctx.emit({ type: 'device', deviceId: d.id, state: dev.getState() })
        }

        for (const d of diff.rebuilt) {
            const dev = this.createDevice(d)
            this.devices.set(d.id, dev)
            if (this.watch?.deviceId === d.id) this.setWatch(null)
            this.ctx.emit({ type: 'values', deviceId: d.id, values: {}, errors: {}, reset: true })
            this.ctx.emit({ type: 'device', deviceId: d.id, state: dev.getState() })
        }

        for (const d of diff.updated) {
            const dev = this.devices.get(d.id)
            if (!dev) continue
            dev.update(d)
            if (this.watch?.deviceId === d.id && !dev.isActive) this.setWatch(null)
        }

        await this.driver.retainDevices(this.activeAddresses())
    }

    // ===========================================================================
    // УСТРОЙСТВА
    // ===========================================================================

    getDevice(id: string): DeviceRuntime | null {
        return this.devices.get(id) ?? null
    }

    requireDevice(id: string): DeviceRuntime {
        const dev = this.devices.get(id)
        if (!dev) throw new AppError('device-not-found', 'Устройство не найдено', { deviceId: id })
        return dev
    }

    getDeviceStates(): Record<string, DeviceLiveState> {
        const out: Record<string, DeviceLiveState> = {}
        for (const [id, dev] of this.devices) out[id] = dev.getState()
        return out
    }

    /** Счётчики обмена по устройствам линии; устройства без обменов не попадают. */
    getDiagnostics(): Record<string, LinkStatsSnapshot> {
        const out: Record<string, LinkStatsSnapshot> = {}
        for (const [id, dev] of this.devices) {
            const stats = this.driver.getDiagnostics(dev.device.address)
            if (stats) out[id] = stats
        }
        return out
    }

    resetDiagnostics(): void {
        this.driver.resetDiagnostics()
        this.emitDiagnostics()
    }

    private emitDiagnostics(): void {
        this.diagnosticsVersion = this.driver.diagnosticsVersion
        this.ctx.emit({ type: 'diagnostics', environmentId: this.env.id, devices: this.getDiagnostics() })
    }

    /** Последние счётчики уходят в окно: после отключения видно, чем закончился обмен. */
    private stopDiagnostics(): void {
        if (!this.diagnosticsTimer) return
        clearInterval(this.diagnosticsTimer)
        this.diagnosticsTimer = null
        if (this.driver.diagnosticsVersion !== this.diagnosticsVersion) this.emitDiagnostics()
    }

    getValues(): Record<string, Record<string, LiveValue>> {
        const out: Record<string, Record<string, LiveValue>> = {}
        for (const [id, dev] of this.devices) out[id] = dev.getLiveValues()
        return out
    }

    // ===========================================================================
    // АВТО-ОБНОВЛЕНИЕ ВКЛАДКИ (одновременно одно)
    // ===========================================================================

    setWatch(target: WatchTarget | null): void {
        if (target) {
            const dev = this.requireDevice(target.deviceId)
            if (!dev.isActive) {
                throw new AppError('device-not-identified', 'Устройство не готово к опросу', { deviceId: target.deviceId })
            }
            this.requireConnected()
        }
        const changed = JSON.stringify(this.watch) !== JSON.stringify(target)
        const sameDevice = this.watch?.deviceId === target?.deviceId
        this.watch = target
        // Сменились только видимые ключи (прокрутка) — опрос не перезапускается, следующий цикл возьмёт новые
        if (target && this.connected) {
            if (!sameDevice || !this.watchLoop.running) this.watchLoop.restart()
        } else this.watchLoop.stop()
        if (changed) this.ctx.emit({ type: 'watch', watch: target })
    }

    // ===========================================================================
    // СКАНИРОВАНИЕ
    // ===========================================================================

    validateScanRequest(input: unknown): unknown {
        return this.driver.parseScanRequest(input)
    }

    async scan(catalog: Profile[], request: unknown, signal: AbortSignal, callbacks: ScanCallbacks): Promise<ScanFound[]> {
        this.requireConnected()
        if (this.scanning) throw new AppError('scan-in-progress', 'Сканирование уже идёт')
        this.scanning = true
        this.emitConnection()
        try {
            return await this.driver.scan(request, catalog, signal, callbacks)
        } finally {
            this.scanning = false
            this.emitConnection()
        }
    }

    // ===========================================================================
    // ЦИКЛЫ
    // ===========================================================================

    private async pollStatuses(signal: AbortSignal): Promise<void> {
        for (const dev of Array.from(this.devices.values())) {
            if (signal.aborted) return
            if (!dev.isActive || dev.writing > 0) continue
            if (this.isCoveredByWatch(dev) || !dev.shouldPollStatus()) continue
            try {
                await dev.pollStatus(signal)
            } catch (e) {
                if (!signal.aborted) log.debug(`Опрос статуса ${dev.device.name}: ${(e as Error).message}`)
            }
        }
    }

    /** Параметр статуса уже читается на открытой вкладке — отдельный запрос не нужен. */
    private isCoveredByWatch(dev: DeviceRuntime): boolean {
        const w = this.watch
        if (!w || w.deviceId !== dev.id || !this.watchLoop.running) return false
        const p = dev.getStatusParameter()
        return p !== null && w.keys.includes(p.key)
    }

    private async pollWatch(signal: AbortSignal): Promise<void> {
        const w = this.watch
        if (!w) return
        const dev = this.devices.get(w.deviceId)
        if (!dev?.isActive) return
        const parameters = w.keys
            .map((key) => dev.getParameter(key))
            .filter((p): p is ProfileParameter => p !== null && isReadable(p) && hasFamilyAddress(p, dev.family))
        if (parameters.length === 0) return
        await dev.read(parameters, { priority: 'watch', signal })
    }

    // ===========================================================================
    // ВНУТРЕННЕЕ
    // ===========================================================================

    /** События устройства проходят наружу, только пока этот объект актуален. */
    private createDevice(d: AttachedDevice): DeviceRuntime {
        const ctx: DeviceContext = {
            emit: (event) => {
                if (this.devices.get(d.id) === dev) this.ctx.emit(event)
            },
            onConfigValueChanged: () => {
                if (this.devices.get(d.id) === dev) this.ctx.onConfigValueChanged()
            },
            getDriver: () => this.driver,
        }
        const dev: DeviceRuntime = new DeviceRuntime(d, this.lookupProfile(d.profileRef), this.env, ctx)
        return dev
    }

    private activeAddresses(): DeviceAddress[] {
        return Array.from(this.devices.values())
            .filter((d) => d.isActive)
            .map((d) => d.device.address)
    }

    /** Heartbeat/EMCY (CANopen), I-Am (BACnet). У Modbus событий нет. */
    private subscribeDeviceEvents(): void {
        if (!this.driver.onDeviceEvent) {
            this.unsubscribeEvents = null
            return
        }
        this.unsubscribeEvents = this.driver.onDeviceEvent((event) => {
            const key = getDeviceAddressKey(event.address, this.env)
            for (const dev of this.devices.values()) {
                if (getDeviceAddressKey(dev.device.address, this.env) !== key) continue
                if (event.type === 'alive') dev.markAlive()
                else if (event.type === 'lost') dev.markOffline(event.reason)
                else dev.markEmergency(event.code, event.message)
                return
            }
        })
    }

    private emitConnection(): void {
        this.ctx.emit({ type: 'connection', environmentId: this.env.id, connection: this.getConnection() })
    }
}