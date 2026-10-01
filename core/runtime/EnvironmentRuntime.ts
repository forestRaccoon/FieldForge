import {
    AppError,
    type DeviceAddress,
    type Profile,
    type ProjectDevice,
    type ProjectEnvironment,
} from '@core/models'
import { ModbusDriver } from '@core/protocols/modbus'
import { scanModbus, type ScanCallbacks, type ScanFound, type ScanRequest } from '@core/scanner'
import { createLogger } from '@core/utils/logger'
import { DeviceRuntime, type DeviceContext } from './DeviceRuntime'
import { PeriodicLoop } from './loop'
import { diffDevices, diffEnvironment } from './reconcile'
import type { ConnectionInfo, DeviceLiveState, LiveValue, WatchTarget } from './types'

const log = createLogger('EnvironmentRuntime')

export function notConnectedError(): AppError {
    return new AppError('not-connected', 'Связь с оборудованием отключена')
}

/**
 * Одно окружение: драйвер, устройства, фоновый опрос статуса, авто-обновление вкладки, сканирование.
 * Все обмены идут через очередь драйвера, поэтому циклы и действия пользователя не сталкиваются на шине.
 */
export class EnvironmentRuntime {
    env: ProjectEnvironment
    driver: ModbusDriver
    enabled = false
    scanning = false
    watch: WatchTarget | null = null

    private readonly devices = new Map<string, DeviceRuntime>()
    private unsubscribeDriver: () => void
    private readonly statusLoop: PeriodicLoop
    private readonly watchLoop: PeriodicLoop

    constructor(
        env: ProjectEnvironment,
        devices: ProjectDevice[],
        private readonly ctx: DeviceContext,
        private readonly lookupProfile: (key: string | null) => Profile | null
    ) {
        this.env = env
        this.driver = new ModbusDriver(env)
        this.unsubscribeDriver = this.subscribeDriver()
        for (const d of devices) this.devices.set(d.id, this.createDevice(d))

        this.statusLoop = new PeriodicLoop('status', (s) => this.pollStatuses(s), () => this.env.protocol.statusIntervalMs)
        this.watchLoop = new PeriodicLoop('watch', (s) => this.pollWatch(s), () => this.env.protocol.watchIntervalMs)
    }

    // ===========================================================================
    // СВЯЗЬ
    // ===========================================================================

    getConnection(): ConnectionInfo {
        return { ...this.driver.getStatus(), enabled: this.enabled }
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
        await this.driver.dispose()
    }

    // ===========================================================================
    // ИЗМЕНЕНИЯ ПРОЕКТА
    // ===========================================================================

    async applyEnvironment(next: ProjectEnvironment): Promise<void> {
        const diff = diffEnvironment(this.env, next)
        this.env = next
        for (const dev of this.devices.values()) dev.setEnvironment(next)

        if (diff.linkChanged) {
            const wasEnabled = this.enabled
            this.statusLoop.stop()
            this.watchLoop.stop()
            this.unsubscribeDriver()
            await this.driver.dispose()

            this.driver = new ModbusDriver(next)
            this.unsubscribeDriver = this.subscribeDriver()
            for (const dev of this.devices.values()) dev.markDisconnected()

            if (wasEnabled) {
                await this.driver.start()
                this.statusLoop.start()
                if (this.watch) this.watchLoop.start()
            }
            this.emitConnection()
            log.info(`Канал пересоздан: ${this.driver.getStatus().description}`)
        } else if (diff.protocolChanged) {
            this.driver.applyProtocolSettings(next)
        }
    }

    async applyDevices(prev: ProjectDevice[], next: ProjectDevice[]): Promise<void> {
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
    // АВТО-ОБНОВЛЕНИЕ ВКЛАДКИ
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
        this.watch = target
        if (target && this.enabled) this.watchLoop.restart()
        else this.watchLoop.stop()
        if (changed) this.ctx.emit({ type: 'watch', watch: target })
    }

    // ===========================================================================
    // СКАНИРОВАНИЕ
    // ===========================================================================

    async scan(
        profiles: Profile[],
        request: ScanRequest,
        signal: AbortSignal,
        callbacks: ScanCallbacks
    ): Promise<ScanFound[]> {
        if (!this.enabled) throw notConnectedError()
        if (this.scanning) throw new AppError('scan-in-progress', 'Сканирование уже идёт')

        this.scanning = true
        this.ctx.emit({ type: 'scan', scanning: true })
        try {
            return await scanModbus(this.driver, this.env, profiles, request, signal, callbacks)
        } finally {
            this.scanning = false
            this.ctx.emit({ type: 'scan', scanning: false })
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
                await dev.pollStatus(this.driver, signal)
            } catch (e) {
                if (!signal.aborted) log.debug(`Опрос статуса ${dev.device.name}: ${(e as Error).message}`)
            }
        }
    }

    /** Параметр статуса и так читается на открытой вкладке — отдельный запрос не нужен. */
    private isCoveredByWatch(dev: DeviceRuntime): boolean {
        const w = this.watch
        if (!w || w.deviceId !== dev.id || !this.watchLoop.running) return false
        const p = dev.getStatusParameter()
        return p !== null && dev.getSection(p.key) === w.section
    }

    private async pollWatch(signal: AbortSignal): Promise<void> {
        const w = this.watch
        if (!w) return
        const dev = this.devices.get(w.deviceId)
        if (!dev?.isActive) return
        const parameters = dev.getReadableParameters(w.section)
        if (parameters.length === 0) return
        await dev.read(this.driver, parameters, { priority: 'watch', signal })
    }

    // ===========================================================================
    // ВНУТРЕННЕЕ
    // ===========================================================================

    /** События устройства проходят, только пока объект актуален: ответы на запросы старого объекта не видны. */
    private createDevice(d: ProjectDevice): DeviceRuntime {
        const ctx: DeviceContext = {
            emit: (event) => {
                if (this.devices.get(d.id) === dev) this.ctx.emit(event)
            },
            onConfigValueChanged: () => {
                if (this.devices.get(d.id) === dev) this.ctx.onConfigValueChanged()
            },
        }
        const dev: DeviceRuntime = new DeviceRuntime(d, this.lookupProfile(d.profileRef), this.env, ctx)
        return dev
    }

    private activeAddresses(): DeviceAddress[] {
        return Array.from(this.devices.values())
            .filter((d) => d.isActive)
            .map((d) => d.device.address)
    }

    private subscribeDriver(): () => void {
        return this.driver.onStatusChange(() => this.emitConnection())
    }

    private emitConnection(): void {
        this.ctx.emit({ type: 'connection', connection: this.getConnection() })
    }
}