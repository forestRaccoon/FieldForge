import {
    AppError,
    getDeviceAddressKey,
    hasFamilyAddress,
    isReadable,
    type DeviceAddress,
    type ProfileParameter,
    type AttachedDevice,
    type Profile,
    type ProjectEnvironment,
} from '@core/models'
import { createProtocolDriver } from '@core/protocols/catalog'
import type { ProtocolDriver, ScanCallbacks, ScanFound } from '@core/protocols'
import { createLogger } from '@core/utils/logger'
import { DeviceRuntime, type DeviceContext } from './DeviceRuntime'
import { PeriodicLoop } from './loop'
import { diffDevices, diffEnvironment } from './reconcile'
import type { ConnectionInfo, DeviceLiveState, LiveValue, RuntimeEvent, WatchTarget } from './types'

const log = createLogger('EnvironmentRuntime')

export function notConnectedError(): AppError {
    return new AppError('not-connected', 'Связь с оборудованием отключена')
}

/** События от окружения наружу (в ProjectRuntime). */
export interface EnvironmentContext {
    emit(event: RuntimeEvent): void
    onConfigValueChanged(): void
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
    private readonly statusLoop: PeriodicLoop
    private readonly watchLoop: PeriodicLoop

    constructor(
        env: ProjectEnvironment,
        devices: AttachedDevice[],
        private readonly ctx: EnvironmentContext,
        private readonly lookupProfile: (key: string | null) => Profile | null
    ) {
        this.env = env
        // Бросает protocol-unsupported, если драйвера для вида окружения ещё нет
        this.driver = createProtocolDriver(env)
        this.unsubscribeDriver = this.driver.onStatusChange(() => this.emitConnection())
        this.subscribeDeviceEvents()
        for (const d of devices) this.devices.set(d.id, this.createDevice(d))

        this.statusLoop = new PeriodicLoop('status', (s) => this.pollStatuses(s), () => this.env.protocol.statusIntervalMs)
        this.watchLoop = new PeriodicLoop('watch', (s) => this.pollWatch(s), () => this.env.protocol.watchIntervalMs)
    }

    // ===========================================================================
    // СВЯЗЬ
    // ===========================================================================

    getConnection(): ConnectionInfo {
        return { ...this.driver.getStatus(), enabled: this.enabled, scanning: this.scanning, available: true }
    }

    async connect(): Promise<void> {
        if (this.enabled) return
        this.enabled = true
        await this.driver.start()
        this.statusLoop.start()
        if (this.watch) this.watchLoop.start()
        this.emitConnection()
    }

    async disconnect(): Promise<void> {
        if (!this.enabled) return
        this.enabled = false
        this.statusLoop.stop()
        this.setWatch(null)
        await this.driver.stop()
        for (const dev of this.devices.values()) dev.markDisconnected()
        this.emitConnection()
    }

    async dispose(): Promise<void> {
        this.statusLoop.stop()
        this.watchLoop.stop()
        this.unsubscribeDriver()
        this.unsubscribeEvents?.()
        await this.driver.dispose()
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

        // Сменился канал (порт, скорость, подсеть) — драйвер пересоздаётся
        const wasEnabled = this.enabled
        this.statusLoop.stop()
        this.watchLoop.stop()
        this.unsubscribeDriver()
        this.unsubscribeEvents?.()
        await this.driver.dispose()

        this.driver = createProtocolDriver(next)
        this.unsubscribeDriver = this.driver.onStatusChange(() => this.emitConnection())
        this.subscribeDeviceEvents()
        for (const dev of this.devices.values()) dev.markDisconnected()

        if (wasEnabled) {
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
            if (!this.enabled) throw notConnectedError()
        }
        const changed = JSON.stringify(this.watch) !== JSON.stringify(target)
        const sameDevice = this.watch?.deviceId === target?.deviceId
        this.watch = target
        // Сменились только видимые ключи (прокрутка) — опрос не перезапускается, следующий цикл возьмёт новые
        if (target && this.enabled) {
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
        if (!this.enabled) throw notConnectedError()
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