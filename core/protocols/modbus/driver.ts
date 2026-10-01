import {
    getModbusSpan,
    isBitArea,
    isReadOnlyArea,
    MODBUS_MAX_READ_REGISTERS,
    type ByteOrder,
    type DeviceAddress,
    type ModbusAddress,
    type ParameterType,
    type ProfileParameter,
    type ProjectEnvironment,
} from '@core/models'
import { encodeWire, fromWire, toWire, type WireValue } from '@core/values'
import { DeviceExceptionError, ProtocolError, isProtocolError, toError } from '../errors'
import type {
    DeviceIdentity,
    DeviceTarget,
    DriverStatus,
    ProtocolDriver,
    ReadOutcome,
    RequestOptions,
    WriteItem,
    WriteOutcome,
} from '../types'
import { planReadBlocks, splitBlock, type ReadBlock } from './blocks'
import { DEVICE_ID_FIELDS, GATEWAY_EXCEPTIONS } from './constants'
import type { ModbusMaster } from './master'
import { createModbusNetwork, getModbusUnit, type ModbusNetwork } from './network'
import { decodeRegisters, encodeRegisters } from './registers'

/** После стольких таймаутов подряд чтение устройства прекращается: оно не отвечает. */
const MAX_CONSECUTIVE_TIMEOUTS = 2

/** Ошибки, после которых продолжать обмен бессмысленно. */
function isFatal(e: unknown): boolean {
    return isProtocolError(e, 'link') || isProtocolError(e, 'closed') || isProtocolError(e, 'aborted')
}

type WriteOp =
    | { kind: 'coil'; address: number; on: boolean }
    | { kind: 'registers'; address: number; registers: number[] }

export class ModbusDriver implements ProtocolDriver {
    readonly family = 'modbus' as const
    private readonly network: ModbusNetwork
    private env: ProjectEnvironment
    private probeAddresses: ModbusAddress[] = [{ area: 'holding', register: 0 }]

    constructor(env: ProjectEnvironment) {
        this.env = env
        this.network = createModbusNetwork(env)
    }

    get kind(): ProjectEnvironment['kind'] {
        return this.env.kind
    }

    // ===========================================================================
    // ЖИЗНЕННЫЙ ЦИКЛ
    // ===========================================================================

    start(): Promise<void> {
        return this.network.start()
    }

    stop(): Promise<void> {
        return this.network.stop()
    }

    dispose(): Promise<void> {
        return this.network.dispose()
    }

    getStatus(): DriverStatus {
        return this.network.getStatus()
    }

    onStatusChange(listener: (status: DriverStatus) => void): () => void {
        return this.network.onStatusChange(listener)
    }

    /**
     * Таймауты, повторы, interFrameDelay применяются сразу.
     * При смене link (порт, скорость, подсеть) драйвер нужно пересоздать.
     */
    applyProtocolSettings(env: ProjectEnvironment): void {
        if (env.kind !== this.env.kind) throw new Error('Вид окружения изменился: драйвер нужно пересоздать')
        this.env = env
        this.network.applyEnvironment(env)
    }

    /** TCP: закрывает соединения устройств, которых больше нет в проекте. */
    retainDevices(addresses: DeviceAddress[]): Promise<void> {
        return this.network.retain(addresses)
    }

    /** Адреса проверки присутствия; второй и следующие пробуются, только если первый не ответил. */
    setProbeAddresses(addresses: ModbusAddress[]): void {
        this.probeAddresses = addresses.length > 0 ? addresses : [{ area: 'holding', register: 0 }]
    }

    /** Держит временное соединение (TCP) на время fn: скан → идентификация → fingerprint без переподключений. */
    async hold<T>(address: DeviceAddress, fn: () => Promise<T>): Promise<T> {
        const handle = this.network.acquire(address, false)
        try {
            return await fn()
        } finally {
            handle.release()
        }
    }

    // ===========================================================================
    // ЧТЕНИЕ
    // ===========================================================================

    async readMany(
        target: DeviceTarget,
        parameters: ProfileParameter[],
        options: RequestOptions
    ): Promise<Map<string, ReadOutcome>> {
        const results = new Map<string, ReadOutcome>()
        const maxRegisters = Math.max(1, Math.min(target.maxReadRegisters, MODBUS_MAX_READ_REGISTERS))
        const { blocks, rejected } = planReadBlocks(parameters, maxRegisters)
        for (const r of rejected) results.set(r.parameter.key, { ok: false, error: r.error })
        if (blocks.length === 0) return results

        const unit = getModbusUnit(target.address)
        const handle = this.network.acquire(target.address, true)
        try {
            let consecutiveTimeouts = 0
            let fatal: Error | null = null

            // Каждый блок — отдельная задача очереди: запись пользователя встаёт между блоками
            for (const block of blocks) {
                if (fatal) {
                    failBlock(block, fatal, results)
                    continue
                }
                try {
                    await this.readBlock(handle.master, unit, block, target.byteOrder, options, results)
                    consecutiveTimeouts = 0
                } catch (e) {
                    const error = toError(e)
                    failBlock(block, error, results)
                    if (isFatal(error)) {
                        fatal = error
                    } else if (++consecutiveTimeouts >= MAX_CONSECUTIVE_TIMEOUTS) {
                        fatal = error
                    }
                }
            }
        } finally {
            handle.release()
        }
        return results
    }

    /**
     * Исключение устройства (недопустимый адрес) внутри блока — делим блок и ищем виновника.
     * Таймаут и прочие ошибки пробрасываются: делить молчащее устройство бессмысленно.
     */
    private async readBlock(
        master: ModbusMaster,
        unit: number,
        block: ReadBlock,
        byteOrder: ByteOrder,
        options: RequestOptions,
        out: Map<string, ReadOutcome>
    ): Promise<void> {
        let raw: number[]
        try {
            raw = await master.run(options, (s) =>
                isBitArea(block.area)
                    ? s.readBits(unit, block.area, block.start, block.count)
                    : s.readRegisters(unit, block.area, block.start, block.count)
            )
        } catch (e) {
            if (e instanceof DeviceExceptionError) {
                if (block.items.length === 1) {
                    out.set(block.items[0].parameter.key, { ok: false, error: e })
                    return
                }
                const [a, b] = splitBlock(block)
                await this.readBlock(master, unit, a, byteOrder, options, out)
                await this.readBlock(master, unit, b, byteOrder, options, out)
                return
            }
            throw e
        }

        for (const item of block.items) {
            const offset = item.address.register - block.start
            const slice = raw.slice(offset, offset + item.span)
            try {
                const wire: WireValue = isBitArea(block.area)
                    ? slice[0]
                    : decodeRegisters(slice, item.parameter.type, byteOrder)
                out.set(item.parameter.key, { ok: true, value: fromWire(item.parameter, 'modbus', wire) })
            } catch (e) {
                out.set(item.parameter.key, { ok: false, error: toError(e) })
            }
        }
    }

    // ===========================================================================
    // ЗАПИСЬ
    // ===========================================================================

    /**
     * Порядок: обычные параметры → прочие connectionRole → modbus.slaveId последним.
     * Значение из нескольких регистров пишется одной задачей очереди (FC 0x06 подряд),
     * поэтому другие запросы между его регистрами не вклиниваются.
     */
    async writeMany(target: DeviceTarget, items: WriteItem[], options: RequestOptions): Promise<Map<string, WriteOutcome>> {
        const results = new Map<string, WriteOutcome>()
        if (items.length === 0) return results

        const unit = getModbusUnit(target.address)
        const handle = this.network.acquire(target.address, true)
        try {
            let fatal: Error | null = null
            for (const item of orderWrites(items)) {
                const key = item.parameter.key
                if (fatal) {
                    results.set(key, { ok: false, error: fatal })
                    continue
                }
                try {
                    const op = prepareWrite(item, target.byteOrder)
                    await handle.master.run(options, async (s) => {
                        if (op.kind === 'coil') {
                            await s.writeCoil(unit, op.address, op.on)
                        } else {
                            for (let i = 0; i < op.registers.length; i++) {
                                await s.writeRegister(unit, op.address + i, op.registers[i])
                            }
                        }
                    })
                    results.set(key, { ok: true })
                } catch (e) {
                    const error = toError(e)
                    results.set(key, { ok: false, error })
                    if (isFatal(error)) fatal = error
                }
            }
        } finally {
            handle.release()
        }
        return results
    }

    // ===========================================================================
    // ПРИСУТСТВИЕ И ИДЕНТИФИКАЦИЯ
    // ===========================================================================

    /**
     * Ответ данными или исключением — устройство есть.
     * Исключения шлюза 0x0A/0x0B — шлюз есть, устройства за ним нет.
     */
    async probe(address: DeviceAddress, options: RequestOptions): Promise<boolean> {
        const unit = getModbusUnit(address)
        const handle = this.network.acquire(address, false)
        try {
            for (const location of this.probeAddresses) {
                try {
                    await handle.master.run(options, (s) =>
                        isBitArea(location.area)
                            ? s.readBits(unit, location.area, location.register, 1)
                            : s.readRegisters(unit, location.area, location.register, 1)
                    )
                    return true
                } catch (e) {
                    if (e instanceof DeviceExceptionError) return !GATEWAY_EXCEPTIONS.has(e.exceptionCode)
                    if (isProtocolError(e, 'timeout') || isProtocolError(e, 'frame')) continue
                    // TCP: не подключились — по этому адресу никого нет
                    if (isProtocolError(e, 'link') && this.env.kind === 'modbus-tcp') return false
                    throw e
                }
            }
            return false
        } finally {
            handle.release()
        }
    }

    /** FC 0x2B. null — устройство не поддерживает функцию или ничего не вернуло. */
    async readIdentity(address: DeviceAddress, options: RequestOptions): Promise<DeviceIdentity | null> {
        const unit = getModbusUnit(address)
        const handle = this.network.acquire(address, false)
        try {
            const objects = await handle.master.run(options, (s) => s.readDeviceIdentification(unit))
            if (objects.size === 0) return null

            const raw: Record<string, string> = {}
            for (const [id, value] of objects) {
                raw[DEVICE_ID_FIELDS[id] ?? `object0x${id.toString(16).padStart(2, '0')}`] = value
            }
            const field = (name: string) => raw[name] || undefined
            return {
                family: 'modbus',
                vendorName: field('vendorName'),
                productName: field('productName'),
                productCode: field('productCode'),
                revision: field('majorMinorRevision'),
                modelName: field('modelName'),
                raw,
            }
        } catch (e) {
            if (e instanceof DeviceExceptionError) return null
            if (isProtocolError(e, 'timeout') || isProtocolError(e, 'frame')) return null
            throw e
        } finally {
            handle.release()
        }
    }

    /** Чтение одного значения по адресу и типу — для fingerprint. Ошибки пробрасываются. */
    async readTyped(
        address: DeviceAddress,
        location: ModbusAddress,
        type: ParameterType,
        byteOrder: ByteOrder,
        options: RequestOptions
    ): Promise<WireValue> {
        const span = getModbusSpan(location.area, type)
        if (span === null) throw new ProtocolError('unsupported', `Тип не размещается в области ${location.area}`)

        const unit = getModbusUnit(address)
        const handle = this.network.acquire(address, false)
        try {
            const raw = await handle.master.run(options, (s) =>
                isBitArea(location.area)
                    ? s.readBits(unit, location.area, location.register, span)
                    : s.readRegisters(unit, location.area, location.register, span)
            )
            return isBitArea(location.area) ? raw[0] : decodeRegisters(raw, type, byteOrder)
        } finally {
            handle.release()
        }
    }
}

// =============================================================================
// ХЕЛПЕРЫ
// =============================================================================

function failBlock(block: ReadBlock, error: Error, out: Map<string, ReadOutcome>): void {
    for (const item of block.items) {
        // Результаты уже прочитанных частей разделённого блока сохраняются
        if (!out.has(item.parameter.key)) out.set(item.parameter.key, { ok: false, error })
    }
}

function writeRank(item: WriteItem): number {
    const role = item.parameter.connectionRole
    if (role === 'modbus.slaveId') return 2
    return role ? 1 : 0
}

function orderWrites(items: WriteItem[]): WriteItem[] {
    return items
        .map((item, index) => ({ item, index }))
        .sort((a, b) => writeRank(a.item) - writeRank(b.item) || a.index - b.index)
        .map((x) => x.item)
}

function prepareWrite(item: WriteItem, byteOrder: ByteOrder): WriteOp {
    const p = item.parameter
    if (p.access === 'r') throw new ProtocolError('unsupported', `Параметр ${p.key} только для чтения`)

    const location = p.address.modbus
    if (!location) throw new ProtocolError('unsupported', `У параметра ${p.key} нет адреса Modbus`)
    if (isReadOnlyArea(location.area)) {
        throw new ProtocolError('unsupported', `Область ${location.area} доступна только для чтения`)
    }

    const wire = toWire(p, 'modbus', item.value)

    if (location.area === 'coil') {
        encodeWire(wire, p.type, 'be') // проверка: только 0 или 1
        return { kind: 'coil', address: location.register, on: wire === 1 }
    }

    const span = getModbusSpan(location.area, p.type)
    if (span === null) throw new ProtocolError('unsupported', `Тип параметра ${p.key} не размещается в ${location.area}`)
    return { kind: 'registers', address: location.register, registers: encodeRegisters(wire, p.type, byteOrder, span) }
}