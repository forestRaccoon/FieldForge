import type { ModbusArea } from '@core/models'

export const FC = {
    READ_COILS: 0x01,
    READ_DISCRETE_INPUTS: 0x02,
    READ_HOLDING_REGISTERS: 0x03,
    READ_INPUT_REGISTERS: 0x04,
    WRITE_SINGLE_COIL: 0x05,
    WRITE_SINGLE_REGISTER: 0x06,
    WRITE_MULTIPLE_REGISTERS: 0x10,
    ENCAPSULATED_INTERFACE: 0x2b,
} as const

export const READ_FC: Record<ModbusArea, number> = {
    coil: FC.READ_COILS,
    discrete: FC.READ_DISCRETE_INPUTS,
    holding: FC.READ_HOLDING_REGISTERS,
    input: FC.READ_INPUT_REGISTERS,
}

/** MEI type для Read Device Identification. */
export const MEI_READ_DEVICE_ID = 0x0e
/**
 * Read Device ID code 0x02 — regular (потоком): базовые объекты и ProductName (0x04), по которому сверяется модель.
 * Устройство только с базовыми объектами по спецификации отвечает на 02 своими базовыми; не ответило — опознание по отпечатку.
 */
export const READ_DEVICE_ID_REGULAR = 0x02

export const EXCEPTION_NAMES: Record<number, string> = {
    0x01: 'функция не поддерживается',
    0x02: 'недопустимый адрес',
    0x03: 'недопустимое значение',
    0x04: 'сбой устройства',
    0x05: 'запрос принят, выполняется',
    0x06: 'устройство занято',
    0x08: 'ошибка чётности памяти',
    0x0a: 'шлюз: путь недоступен',
    0x0b: 'шлюз: устройство не ответило',
}

/** Ответ шлюза, за которым нет устройства. */
export const GATEWAY_EXCEPTIONS = new Set([0x0a, 0x0b])

/** Object ID → поле идентификации. */
export const DEVICE_ID_FIELDS: Record<number, string> = {
    0x00: 'vendorName',
    0x01: 'productCode',
    0x02: 'majorMinorRevision',
    0x03: 'vendorUrl',
    0x04: 'productName',
    0x05: 'modelName',
    0x06: 'userApplicationName',
}