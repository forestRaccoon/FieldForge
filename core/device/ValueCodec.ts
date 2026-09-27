import type { ByteOrder, ParameterType, ProfileParameter } from '@core/models'
import { getRegisterCount } from '@core/models'

// =============================================================================
// КОДИРОВАНИЕ / ДЕКОДИРОВАНИЕ 16-БИТНЫХ ЗНАЧЕНИЙ
// =============================================================================

/**
 * Собирает 16-битное значение из одного регистра.
 */
function registerToUint16(register: number): number {
    return register & 0xffff
}

/**
 * Преобразует 16-битное значение в знаковое (int16).
 */
function uint16ToInt16(value: number): number {
    const v = value & 0xffff
    return v >= 0x8000 ? v - 0x10000 : v
}

/**
 * Преобразует знаковое int16 в беззнаковое представление для записи.
 */
function int16ToUint16(value: number): number {
    return value < 0 ? value + 0x10000 : value
}

// =============================================================================
// РАБОТА С БАЙТАМИ ВНУТРИ РЕГИСТРА
// =============================================================================

/**
 * Меняет байты внутри 16-битного значения.
 * swapBytes = true: 0xABCD → 0xCDAB
 */
function swapBytes16(value: number): number {
    return ((value & 0xff) << 8) | ((value >> 8) & 0xff)
}

// =============================================================================
// СБОРКА 32-БИТНЫХ ЗНАЧЕНИЙ ИЗ ДВУХ РЕГИСТРОВ
// =============================================================================

/**
 * Собирает 32-битное значение из двух 16-битных регистров с учётом byteOrder.
 *
 * Регистры Modbus: regs[0] — младший адрес, regs[1] — старший адрес.
 * По умолчанию (ABCD): regs[0] = старшая половина, regs[1] = младшая.
 * (это соответствует big-endian в терминах Modbus)
 *
 * swapWords меняет регистры местами. swapBytes меняет байты внутри каждого регистра.
 */
function registersToUint32(regs: [number, number], byteOrder: ByteOrder): number {
    let [r0, r1] = regs

    // swapWords: меняем регистры местами
    if (byteOrder.swapWords) {
        [r0, r1] = [r1, r0]
    }

    // swapBytes: меняем байты внутри каждого регистра
    if (byteOrder.swapBytes) {
        r0 = swapBytes16(r0)
        r1 = swapBytes16(r1)
    }

    // Собираем big-endian: старший регистр первый
    return ((r0 >>> 0) * 0x10000 + (r1 >>> 0)) >>> 0
}

/**
 * Разбирает 32-битное значение на два регистра с учётом byteOrder.
 * Обратная операция к registersToUint32.
 */
function uint32ToRegisters(value: number, byteOrder: ByteOrder): [number, number] {
    const v = value >>> 0
    let r0 = (v >>> 16) & 0xffff
    let r1 = v & 0xffff

    if (byteOrder.swapBytes) {
        r0 = swapBytes16(r0)
        r1 = swapBytes16(r1)
    }

    if (byteOrder.swapWords) {
        [r0, r1] = [r1, r0]
    }

    return [r0, r1]
}

// =============================================================================
// FLOAT32
// =============================================================================

function uint32ToFloat32(value: number): number {
    const buf = Buffer.alloc(4)
    buf.writeUInt32BE(value >>> 0, 0)
    return buf.readFloatBE(0)
}

function float32ToUint32(value: number): number {
    const buf = Buffer.alloc(4)
    buf.writeFloatBE(value, 0)
    return buf.readUInt32BE(0) >>> 0
}

// =============================================================================
// ПУБЛИЧНЫЙ API
// =============================================================================

/**
 * Декодирует массив регистров в человекочитаемое значение.
 *
 * @param registers — массив сырых 16-битных значений из Modbus
 * @param type — тип параметра
 * @param byteOrder — порядок байт/слов
 * @param scale — множитель (по умолчанию 1)
 * @returns число после применения scale
 */
export function decodeValue(
    registers: number[],
    type: ParameterType,
    byteOrder: ByteOrder,
    scale: number = 1
): number {
    const expected = getRegisterCount(type)
    if (registers.length !== expected) {
        throw new Error(
            `Ожидалось ${expected} регистров для типа ${type}, получено ${registers.length}`
        )
    }

    let raw: number

    switch (type) {
        case 'uint16':
            raw = registerToUint16(registers[0])
            break

        case 'int16':
            raw = uint16ToInt16(registers[0])
            break

        case 'uint32': {
            let [r0, r1] = registers as [number, number]
            raw = registersToUint32([r0, r1], byteOrder)
            break
        }

        case 'int32': {
            const u = registersToUint32(registers as [number, number], byteOrder)
            raw = u >= 0x80000000 ? u - 0x100000000 : u
            break
        }

        case 'float32': {
            const u = registersToUint32(registers as [number, number], byteOrder)
            raw = uint32ToFloat32(u)
            break
        }

        default: {
            const _exhaustive: never = type
            throw new Error(`Неподдерживаемый тип: ${_exhaustive}`)
        }
    }

    return raw * scale
}

/**
 * Кодирует человекочитаемое значение в массив регистров.
 * Обратная операция к decodeValue.
 */
export function encodeValue(
    value: number,
    type: ParameterType,
    byteOrder: ByteOrder,
    scale: number = 1
): number[] {
    // Убираем scale
    const raw = value / scale

    switch (type) {
        case 'uint16': {
            const v = Math.round(raw)
            if (v < 0 || v > 0xffff) {
                throw new Error(`Значение ${value} (raw=${v}) вне диапазона uint16`)
            }
            return [v]
        }

        case 'int16': {
            const v = Math.round(raw)
            if (v < -0x8000 || v > 0x7fff) {
                throw new Error(`Значение ${value} (raw=${v}) вне диапазона int16`)
            }
            return [int16ToUint16(v)]
        }

        case 'uint32': {
            const v = Math.round(raw)
            if (v < 0 || v > 0xffffffff) {
                throw new Error(`Значение ${value} (raw=${v}) вне диапазона uint32`)
            }
            return uint32ToRegisters(v, byteOrder)
        }

        case 'int32': {
            const v = Math.round(raw)
            if (v < -0x80000000 || v > 0x7fffffff) {
                throw new Error(`Значение ${value} (raw=${v}) вне диапазона int32`)
            }
            const u = v < 0 ? v + 0x100000000 : v
            return uint32ToRegisters(u, byteOrder)
        }

        case 'float32': {
            const u = float32ToUint32(raw)
            return uint32ToRegisters(u, byteOrder)
        }

        default: {
            const _exhaustive: never = type
            throw new Error(`Неподдерживаемый тип: ${_exhaustive}`)
        }
    }
}

// =============================================================================
// УТИЛИТЫ ДЛЯ РАБОТЫ С ПАРАМЕТРОМ ПРОФИЛЯ
// =============================================================================

/**
 * Извлекает scale из параметра профиля.
 * Для enum и digits scale не применяется.
 */
export function getParameterScale(parameter: ProfileParameter): number {
    if (parameter.valueType === 'numeric') {
        return parameter.scale ?? 1
    }
    return 1
}

/**
 * Проверяет, нужно ли применять scale.
 * Для enum scale не имеет смысла — значения там дискретные коды.
 */
export function hasScale(parameter: ProfileParameter): boolean {
    return parameter.valueType === 'numeric' && (parameter.scale ?? 1) !== 1
}