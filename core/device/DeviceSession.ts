import {
    type Profile,
    type ProfileParameter,
    type ByteOrder,
    getAddressRange,
    getRegisterCount,
} from '@core/models'
import { ModbusClient } from '@core/modbus'
import { decodeValue, encodeValue, getParameterScale } from './ValueCodec'
import { createLogger } from '@core/utils/logger'

const log = createLogger('DeviceSession')

// =============================================================================
// КОНСТАНТЫ
// =============================================================================

const HARD_MAX_REGISTERS = 125

// =============================================================================
// ТИПЫ
// =============================================================================

export type SectionName = 'configuration' | 'monitoring' | 'communication'

export type ParameterValues = Record<string, number>

export type ConnectionRole =
    | 'slaveId'
    | 'rtu.baudRate'
    | 'rtu.dataBits'
    | 'rtu.parity'
    | 'rtu.stopBits'

export interface ConnectionChange {
    role: ConnectionRole
    value: number
}

export interface ReadResult {
    values: ParameterValues
    errors: Array<{ key: string; message: string }>
}

export interface WriteResult {
    written: string[]
    errors: Array<{ key: string; message: string }>
    connectionChanges: ConnectionChange[]
}

export interface DeviceSessionOptions {
    maxReadRegisters?: number
}

// =============================================================================
// ВНУТРЕННИЕ ТИПЫ
// =============================================================================

interface AddressRange {
    key: string
    parameter: ProfileParameter
    range: [number, number]
}

interface ReadBlock {
    start: number
    count: number
    parameters: AddressRange[]
}

// =============================================================================
// СЕССИЯ
// =============================================================================

export class DeviceSession {
    private readonly client: ModbusClient
    private readonly profile: Profile
    private readonly byteOrder: ByteOrder
    private readonly maxReadRegisters: number

    private readonly parametersByKey: Map<string, ProfileParameter> = new Map()
    private readonly parametersBySection: Record<SectionName, ProfileParameter[]>

    constructor(
        client: ModbusClient,
        profile: Profile,
        byteOrder: ByteOrder,
        options: DeviceSessionOptions = {}
    ) {
        this.client = client
        this.profile = profile
        this.byteOrder = byteOrder

        const max = options.maxReadRegisters ?? HARD_MAX_REGISTERS
        this.maxReadRegisters = Math.max(1, Math.min(max, HARD_MAX_REGISTERS))

        const config = profile.configuration.parameters
        const monitoring = profile.monitoring.parameters
        const communication = profile.communication.parameters

        for (const p of [...config, ...monitoring, ...communication]) {
            this.parametersByKey.set(p.key, p)
        }

        this.parametersBySection = {
            configuration: config,
            monitoring,
            communication,
        }
    }

    // ===========================================================================
    // ИНФОРМАЦИЯ
    // ===========================================================================

    getProfile(): Profile {
        return this.profile
    }

    getByteOrder(): ByteOrder {
        return this.byteOrder
    }

    getParameter(key: string): ProfileParameter | null {
        return this.parametersByKey.get(key) ?? null
    }

    // ===========================================================================
    // ЧТЕНИЕ ОДНОГО
    // ===========================================================================

    async readParameter(key: string): Promise<number> {
        const parameter = this.parametersByKey.get(key)
        if (!parameter) {
            throw new Error(`Параметр не найден в профиле: ${key}`)
        }
        const registers = await this.readParameterRegisters(parameter)
        const scale = getParameterScale(parameter)
        return decodeValue(registers, parameter.type, this.byteOrder, scale)
    }

    // ===========================================================================
    // ЧТЕНИЕ МНОГИХ
    // ===========================================================================

    /**
     * Читает набор параметров. Группирует по смежным адресам.
     *
     * Если какой-то регистр внутри блока не прочитался — только его
     * параметры попадают в errors. Остальные из того же блока
     * всё равно записываются в values.
     */
    async readParameters(keys: string[]): Promise<ReadResult> {
        const values: ParameterValues = {}
        const errors: Array<{ key: string; message: string }> = []

        const params: ProfileParameter[] = []
        for (const key of keys) {
            const p = this.parametersByKey.get(key)
            if (p) params.push(p)
            else errors.push({ key, message: 'Параметр не найден в профиле' })
        }

        const blocks = this.buildReadBlocks(params)

        for (const block of blocks) {
            // Возвращает массив длиной block.count.
            // На месте непрочитанных регистров — null.
            const registers = await this.readBlockWithFallback(
                block.start,
                block.count
            )

            this.extractValuesFromBlock(block, registers, values, errors)
        }

        return { values, errors }
    }

    async readSection(section: SectionName): Promise<ReadResult> {
        const keys = this.parametersBySection[section].map((p) => p.key)
        return this.readParameters(keys)
    }

    async readAll(): Promise<ReadResult> {
        const keys = Array.from(this.parametersByKey.keys())
        return this.readParameters(keys)
    }

    // ===========================================================================
    // ЗАПИСЬ
    // ===========================================================================

    async writeParameter(key: string, value: number): Promise<void> {
        const parameter = this.parametersByKey.get(key)
        if (!parameter) {
            throw new Error(`Параметр не найден в профиле: ${key}`)
        }
        if (parameter.access === 'r') {
            throw new Error(`Параметр ${key} доступен только для чтения`)
        }

        const scale = getParameterScale(parameter)
        const registers = encodeValue(value, parameter.type, this.byteOrder, scale)

        for (let i = 0; i < registers.length; i++) {
            await this.client.writeSingleRegister(parameter.address + i, registers[i])
        }
    }

    async writeParameters(values: Record<string, number>): Promise<WriteResult> {
        const written: string[] = []
        const errors: Array<{ key: string; message: string }> = []
        const connectionChanges: ConnectionChange[] = []

        for (const [key, value] of Object.entries(values)) {
            const parameter = this.parametersByKey.get(key)
            try {
                await this.writeParameter(key, value)
                written.push(key)

                if (parameter?.connectionRole) {
                    connectionChanges.push({
                        role: parameter.connectionRole as ConnectionRole,
                        value,
                    })
                }
            } catch (e) {
                errors.push({ key, message: (e as Error).message })
            }
        }

        return { written, errors, connectionChanges }
    }

    // ===========================================================================
    // ИДЕНТИФИКАЦИЯ
    // ===========================================================================

    async readDeviceIdentification() {
        return this.client.readDeviceIdentification()
    }

    // ===========================================================================
    // ВНУТРЕННЕЕ: ЧТЕНИЕ С FALLBACK
    // ===========================================================================

    private async readParameterRegisters(
        parameter: ProfileParameter
    ): Promise<number[]> {
        const count = getRegisterCount(parameter.type)
        return this.client.readHoldingRegisters(parameter.address, count)
    }

    /**
     * Читает блок регистров. Не бросает исключение при неудаче на
     * одиночном регистре — возвращает массив с null на месте непрочитанных.
     *
     * Логика:
     *   - пробуем прочитать весь блок
     *   - если упал — делим пополам и рекурсивно читаем каждую половину
     *   - если один регистр не читается — вместо значения ставим null,
     *     остальные сохраняются
     */
    private async readBlockWithFallback(
        start: number,
        count: number
    ): Promise<Array<number | null>> {
        try {
            const registers = await this.client.readHoldingRegisters(start, count)
            return registers
        } catch (e) {
            if (count <= 1) {
                log.warn(`Регистр ${start} не прочитан: ${(e as Error).message}`)
                return [null]
            }

            const half = Math.floor(count / 2)
            log.debug(
                `Блок [${start}, ${count}] не прошёл — делю на [${start}, ${half}] и [${start + half}, ${count - half}]`
            )

            const first = await this.readBlockWithFallback(start, half)
            const second = await this.readBlockWithFallback(
                start + half,
                count - half
            )

            return [...first, ...second]
        }
    }

    // ===========================================================================
    // ВНУТРЕННЕЕ: ГРУППИРОВКА
    // ===========================================================================

    private buildReadBlocks(parameters: ProfileParameter[]): ReadBlock[] {
        if (parameters.length === 0) return []

        const ranges: AddressRange[] = parameters.map((p) => ({
            key: p.key,
            parameter: p,
            range: getAddressRange(p.address, p.type),
        }))

        ranges.sort((a, b) => a.range[0] - b.range[0])

        const blocks: ReadBlock[] = []
        let current: ReadBlock | null = null

        for (const r of ranges) {
            const [start, end] = r.range

            if (current === null) {
                current = { start, count: end - start + 1, parameters: [r] }
                continue
            }

            const currentEnd: number = current.start + current.count - 1

            if (start === currentEnd + 1) {
                const newCount = end - current.start + 1

                if (newCount <= this.maxReadRegisters) {
                    current.count = newCount
                    current.parameters.push(r)
                    continue
                }
            }

            blocks.push(current)
            current = { start, count: end - start + 1, parameters: [r] }
        }

        if (current !== null) {
            blocks.push(current)
        }

        return blocks
    }

    /**
     * Извлекает значения параметров из прочитанного блока.
     * Если хотя бы один регистр параметра == null, параметр попадает
     * в errors и не записывается в values.
     */
    private extractValuesFromBlock(
        block: ReadBlock,
        registers: Array<number | null>,
        out: ParameterValues,
        errors: Array<{ key: string; message: string }>
    ): void {
        for (const { key, parameter, range } of block.parameters) {
            const offset = range[0] - block.start
            const count = getRegisterCount(parameter.type)
            const slice = registers.slice(offset, offset + count)

            // Проверяем, что все нужные регистры прочитаны
            if (slice.some((v) => v === null)) {
                errors.push({
                    key,
                    message: `Регистр(ы) не прочитан(ы): ${range[0]}–${range[1]}`,
                })
                continue
            }

            try {
                const scale = getParameterScale(parameter)
                out[key] = decodeValue(
                    slice as number[],
                    parameter.type,
                    this.byteOrder,
                    scale
                )
            } catch (e) {
                log.warn(`Ошибка декодирования ${key}: ${(e as Error).message}`)
                errors.push({ key, message: (e as Error).message })
            }
        }
    }
}