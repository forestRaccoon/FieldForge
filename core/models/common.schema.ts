import { z } from 'zod'

// =============================================================================
// КОНСТАНТЫ MODBUS
// =============================================================================

export const SLAVE_ID_MIN = 1
export const SLAVE_ID_MAX = 247

export const MODBUS_TCP_DEFAULT_PORT = 502
export const MODBUS_TCP_MIN_PORT = 1
export const MODBUS_TCP_MAX_PORT = 65535

// =============================================================================
// БАЗОВЫЕ СТРОКОВЫЕ ТИПЫ
// =============================================================================

/**
 * UUID v4 — используется для идентификаторов профилей и устройств.
 */
export const UuidSchema = z.string().uuid()
export type Uuid = z.infer<typeof UuidSchema>

/**
 * Semver-версия. Формат: MAJOR.MINOR.PATCH
 */
export const SemverSchema = z
    .string()
    .regex(/^\d+\.\d+\.\d+$/, 'Ожидается semver в формате MAJOR.MINOR.PATCH')
export type Semver = z.infer<typeof SemverSchema>

/**
 * ISO 8601 timestamp с временной зоной (UTC). Пример: 2026-09-27T09:40:15Z
 */
export const IsoDateSchema = z.string().datetime({ offset: false })
export type IsoDate = z.infer<typeof IsoDateSchema>

// =============================================================================
// ЛОКАЛИЗАЦИЯ
// =============================================================================

/**
 * Двуязычный текст. Используется во всех текстовых полях профиля.
 * Оба поля обязательны и непустые.
 */
export const LocalizedSchema = z.object({
    en: z.string().min(1),
    ru: z.string().min(1),
})
export type Localized = z.infer<typeof LocalizedSchema>

// =============================================================================
// ПОРЯДОК БАЙТ
// =============================================================================

/**
 * Порядок байт и слов для 32-битных значений.
 *
 * swapBytes: false, swapWords: false  →  ABCD (стандарт Modbus, big-endian)
 * swapBytes: true,  swapWords: false  →  BADC
 * swapBytes: false, swapWords: true   →  CDAB
 * swapBytes: true,  swapWords: true   →  DCBA
 *
 * Для 16-битных значений (word, int16) применяется только swapBytes.
 */
export const ByteOrderSchema = z.object({
    swapBytes: z.boolean(),
    swapWords: z.boolean(),
})
export type ByteOrder = z.infer<typeof ByteOrderSchema>

// =============================================================================
// АДРЕСАЦИЯ УСТРОЙСТВ
// =============================================================================

/**
 * Адрес устройства на RTU-шине. Slave ID от 1 до 247.
 */
export const RtuAddressSchema = z
    .object({
        slaveId: z.number().int().min(SLAVE_ID_MIN).max(SLAVE_ID_MAX),
    })
    .strict()
export type RtuAddress = z.infer<typeof RtuAddressSchema>

/**
 * Адрес устройства в TCP-сети. IPv4 + Unit ID.
 */
export const TcpAddressSchema = z
    .object({
        ip: z.string().ip({ version: 'v4' }),
        unitId: z
            .number()
            .int()
            .min(SLAVE_ID_MIN)
            .max(SLAVE_ID_MAX),
    })
    .strict()
export type TcpAddress = z.infer<typeof TcpAddressSchema>

/**
 * Универсальный адрес — либо RTU (slaveId), либо TCP (ip + unitId).
 * Различается по структуре объекта: наличие `slaveId` → RTU, наличие `ip` → TCP.
 */
export const AddressSchema = z.union([RtuAddressSchema, TcpAddressSchema])
export type Address = z.infer<typeof AddressSchema>

// =============================================================================
// УТИЛИТЫ
// =============================================================================

/**
 * Хелпер для определения типа адреса.
 */
export function isRtuAddress(address: Address): address is RtuAddress {
    return 'slaveId' in address
}

export function isTcpAddress(address: Address): address is TcpAddress {
    return 'ip' in address
}

/**
 * Хелпер для получения человекочитаемого представления адреса.
 * RTU:   "1"            (slaveId)
 * TCP:   "192.168.1.10" (ip)
 */
export function formatAddress(address: Address): string {
    if (isRtuAddress(address)) return String(address.slaveId)
    return address.ip
}