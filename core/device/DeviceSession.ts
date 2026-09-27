import {
    type Profile,
    type ProfileParameter,
    type ProfileSection,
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

/** Максимум регистров за один запрос FC 0x03. */
const MAX_REGISTERS_PER_REQUEST = 125

// =============================================================================
// ТИПЫ
// =============================================================================

export type SectionName = 'configuration' | 'monitoring' | 'communication'

/** Результат чтения группы параметров: ключ → человекочитаемое значение. */
export type ParameterValues = Record<string, number>

export interface ReadResult {
    /** Успешно прочитанные значения. */
    values: ParameterValues
    /** Ключи параметров, которые не удалось прочитать, с сообщением об ошибке. */
    errors: Array<{ key: string; message: string }>
}

export interface WriteResult {
    /** Ключи успешно записанных параметров. */
    written: string[]
    /** Ошибки записи. */
    errors: Array<{ key: string; message: string }>
}

// =============================================================================
// ВСПОМОГАТЕЛЬНЫЕ ТИПЫ ДЛЯ ГРУППИРОВКИ
// =============================================================================

interface AddressRange {
    /** Ключ параметра. */
    key: string
    /** Параметр профиля. */
    parameter: ProfileParameter
    /** Диапазон адресов [start, end]. */
    range: [number, number]
}

interface ReadBlock {
    /** Начальный адрес блока. */
    start: number
    /** Количество регистров. */
    count: number
    /** Параметры, попадающие в этот блок. */
    parameters: AddressRange[]
}

// =============================================================================
// СЕССИЯ
// =============================================================================

export class DeviceSession {
    private readonly client: ModbusClient
    private readonly profile: Profile
    private readonly byteOrder: ByteOrder

    /**
     * Индекс: key параметра → параметр профиля.
     * Строится один раз при создании сессии.
     */
    private readonly parametersByKey: Map<string, ProfileParameter> = new Map()

    /**
     * Индекс: section → список параметров.
     */
    private readonly parametersBySection: Record<SectionName, ProfileParameter[]>

    constructor(client: ModbusClient, profile: Profile, byteOrder: ByteOrder) {
        this.client = client
        this.profile = profile
        this.byteOrder = byteOrder

        // Строим индекс параметров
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
    // ЧТЕНИЕ ОДНОГО ПАРАМЕТРА
    // ===========================================================================

    /**
     * Читает один параметр по ключу.
     * Возвращает человекочитаемое значение (после scale).
     */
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
    // ЧТЕНИЕ НЕСКОЛЬКИХ ПАРАМЕТРОВ
    // ===========================================================================

    /**
     * Читает набор параметров по ключам.
     * Группирует по смежным адресам, чтобы минимизировать количество запросов.
     *
     * Ошибка одного блока не прерывает чтение остальных — попадает в `errors`.
     */
    async readParameters(keys: string[]): Promise<ReadResult> {
        const values: ParameterValues = {}
        const errors: Array<{ key: string; message: string }> = []

        // Отбираем параметры, которые нужно прочитать
        const params: ProfileParameter[] = []
        for (const key of keys) {
            const p = this.parametersByKey.get(key)
            if (p) params.push(p)
            else errors.push({ key, message: 'Параметр не найден в профиле' })
        }

        // Группируем по смежным адресам
        const blocks = this.buildReadBlocks(params)

        // Читаем каждый блок
        for (const block of blocks) {
            try {
                const registers = await this.client.readHoldingRegisters(block.start, block.count)
                this.extractValuesFromBlock(block, registers, values)
            } catch (e) {
                // Ошибка блока — все параметры этого блока попадают в errors
                const message = (e as Error).message
                for (const p of block.parameters) {
                    errors.push({ key: p.key, message })
                }
            }
        }

        return { values, errors }
    }

    /**
     * Читает все параметры указанной секции.
     */
    async readSection(section: SectionName): Promise<ReadResult> {
        const keys = this.parametersBySection[section].map((p) => p.key)
        return this.readParameters(keys)
    }

    /**
     * Читает все параметры всех секций.
     */
    async readAll(): Promise<ReadResult> {
        const keys = Array.from(this.parametersByKey.keys())
        return this.readParameters(keys)
    }

    // ===========================================================================
    // ЗАПИСЬ
    // ===========================================================================

    /**
     * Записывает один параметр по ключу.
     * Значение — человекочитаемое (до scale).
     *
     * Для параметров, занимающих 2 регистра (real, int32, uint32),
     * пока поддерживаем только запись целых значений в int32/uint32/float32 —
     * но запись всегда через FC 0x06 (по одному регистру), поэтому
     * для 32-битных значений записываются два регистра поочерёдно.
     */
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

        // Записываем последовательно по одному регистру
        for (let i = 0; i < registers.length; i++) {
            const address = parameter.address + i
            await this.client.writeSingleRegister(address, registers[i])
        }
    }

    /**
     * Записывает несколько параметров последовательно.
     * Ошибка одного параметра не прерывает остальные — попадает в errors.
     *
     * ВАЖНО: на одной шине записи идут последовательно, не параллельно.
     * Это уже обеспечивается очередью ModbusClient.
     */
    async writeParameters(
        values: Record<string, number>
    ): Promise<WriteResult> {
        const written: string[] = []
        const errors: Array<{ key: string; message: string }> = []

        for (const [key, value] of Object.entries(values)) {
            try {
                await this.writeParameter(key, value)
                written.push(key)
            } catch (e) {
                errors.push({ key, message: (e as Error).message })
            }
        }

        return { written, errors }
    }

    // ===========================================================================
    // ИДЕНТИФИКАЦИЯ
    // ===========================================================================

    /**
     * Проксирует в ModbusClient чтение идентификации устройства (FC 0x2B).
     */
    async readDeviceIdentification() {
        return this.client.readDeviceIdentification()
    }

    // ===========================================================================
    // ВНУТРЕННЕЕ: ЧТЕНИЕ РЕГИСТРОВ ПАРАМЕТРА
    // ===========================================================================

    private async readParameterRegisters(parameter: ProfileParameter): Promise<number[]> {
        const count = getRegisterCount(parameter.type)
        return this.client.readHoldingRegisters(parameter.address, count)
    }

    // ===========================================================================
    // ВНУТРЕННЕЕ: ГРУППИРОВКА ПО СМЕЖНЫМ АДРЕСАМ
    // ===========================================================================

    /**
     * Строит блоки для чтения: группирует параметры по смежным адресам.
     *
     * Правила:
     *   - Смежные адреса (без «дырок») объединяются в один блок.
     *   - «Дырки» НЕ заполняются: если между параметрами разрыв, это разные блоки.
     *   - Максимум 125 регистров в блоке — если больше, разбиваем.
     *
     * Пример:
     *   Параметры: 100, 101, 102, 105, 106, 107
     *   Блоки: [100, 3], [105, 3]
     */
    private buildReadBlocks(parameters: ProfileParameter[]): ReadBlock[] {
        if (parameters.length === 0) return []

        // 1. Строим список диапазонов
        const ranges: AddressRange[] = parameters.map((p) => ({
            key: p.key,
            parameter: p,
            range: getAddressRange(p.address, p.type),
        }))

        // 2. Сортируем по начальному адресу
        ranges.sort((a, b) => a.range[0] - b.range[0])

        // 3. Собираем блоки из смежных диапазонов
        const blocks: ReadBlock[] = []
        let current: ReadBlock | null = null

        for (const r of ranges) {
            const [start, end] = r.range

            if (current === null) {
                // Первый параметр — начинаем новый блок
                current = { start, count: end - start + 1, parameters: [r] }
                continue
            }

            const currentEnd: number = current.start + current.count - 1

            // Если следующий диапазон начинается сразу после текущего (end + 1)
            // — присоединяем к текущему блоку
            if (start === currentEnd + 1) {
                const newCount = end - current.start + 1

                // Проверяем лимит 125 регистров
                if (newCount <= MAX_REGISTERS_PER_REQUEST) {
                    current.count = newCount
                    current.parameters.push(r)
                    continue
                }
            }

            // Иначе — закрываем текущий блок и начинаем новый
            blocks.push(current)
            current = { start, count: end - start + 1, parameters: [r] }
        }

        if (current !== null) {
            blocks.push(current)
        }

        return blocks
    }

    /**
     * Извлекает значения параметров из прочитанного блока регистров.
     * Для каждого параметра берёт его срез из буфера, декодирует, кладёт в результат.
     */
    private extractValuesFromBlock(
        block: ReadBlock,
        registers: number[],
        out: ParameterValues
    ): void {
        for (const { key, parameter, range } of block.parameters) {
            const offset = range[0] - block.start
            const count = getRegisterCount(parameter.type)
            const slice = registers.slice(offset, offset + count)

            try {
                const scale = getParameterScale(parameter)
                out[key] = decodeValue(slice, parameter.type, this.byteOrder, scale)
            } catch (e) {
                log.warn(`Ошибка декодирования ${key}: ${(e as Error).message}`)
                // Пропускаем — параметр не попадёт в values
            }
        }
    }
}