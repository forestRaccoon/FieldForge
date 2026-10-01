import { z } from 'zod'

// =============================================================================
// ЛОКАЛИ
// =============================================================================

export const LOCALES = ['ru', 'en'] as const
export type Locale = (typeof LOCALES)[number]

// =============================================================================
// БАЗОВЫЕ ТИПЫ
// =============================================================================

export const UuidSchema = z.string().uuid()
export type Uuid = z.infer<typeof UuidSchema>

export const SemverSchema = z
    .string()
    .regex(/^\d+\.\d+\.\d+$/, 'Ожидается версия вида MAJOR.MINOR.PATCH')
export type Semver = z.infer<typeof SemverSchema>

/** ISO 8601 в UTC, как отдаёт Date.toISOString(): 2026-10-01T05:39:39.118Z */
export const IsoDateSchema = z.string().datetime({ offset: false })
export type IsoDate = z.infer<typeof IsoDateSchema>

/** Двуязычный текст. Оба поля обязательны. */
export const LocalizedSchema = z
    .object({ en: z.string().min(1), ru: z.string().min(1) })
    .strict()
export type Localized = z.infer<typeof LocalizedSchema>

export const PortSchema = z.number().int().min(1).max(65535)

// =============================================================================
// ЦЕЛЫЕ ЧИСЛА В ДЕСЯТИЧНОМ ИЛИ HEX-ВИДЕ
// =============================================================================

const HEX_RE = /^0x[0-9a-f]+$/i

/**
 * Целое число в диапазоне [min, max]. В профиле можно писать числом (40961)
 * или hex-строкой ("0xA001"). После разбора всегда number.
 */
export function intOrHex(min: number, max: number) {
    return z.preprocess(
        (v) => (typeof v === 'string' && HEX_RE.test(v) ? parseInt(v.slice(2), 16) : v),
        z
            .number({
                invalid_type_error: 'Ожидается целое число или hex-строка вида "0x1F00"',
            })
            .int('Ожидается целое число')
            .min(min, `Минимум ${formatBound(min)}`)
            .max(max, `Максимум ${formatBound(max)}`)
    )
}

function formatBound(n: number): string {
    return n > 255 ? `${n} (0x${n.toString(16).toUpperCase()})` : String(n)
}

// =============================================================================
// MODBUS: ОБЩЕЕ ДЛЯ ПРОФИЛЯ И ПРОЕКТА
// =============================================================================

/**
 * Порядок байт для значений из нескольких регистров.
 *   ABCD — {false, false}   BADC — {true, false}
 *   CDAB — {false, true}    DCBA — {true, true}
 */
export const ByteOrderSchema = z
    .object({ swapBytes: z.boolean(), swapWords: z.boolean() })
    .strict()
export type ByteOrder = z.infer<typeof ByteOrderSchema>

export const DEFAULT_BYTE_ORDER: Readonly<ByteOrder> = { swapBytes: false, swapWords: false }

export const SLAVE_ID_MIN = 1
export const SLAVE_ID_MAX = 247
export const SlaveIdSchema = z.number().int().min(SLAVE_ID_MIN).max(SLAVE_ID_MAX)

// =============================================================================
// ПОСЛЕДОВАТЕЛЬНЫЙ ПОРТ
// =============================================================================

export const PARITIES = ['none', 'even', 'odd'] as const
export type Parity = (typeof PARITIES)[number]

/** Стандартный список для UI. Схема допускает любую положительную скорость. */
export const STANDARD_BAUD_RATES = [1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200] as const

export const SerialFormatSchema = z
    .object({
        baudRate: z.number().int().positive(),
        dataBits: z.union([z.literal(7), z.literal(8)]),
        parity: z.enum(PARITIES),
        stopBits: z.union([z.literal(1), z.literal(2)]),
    })
    .strict()
export type SerialFormat = z.infer<typeof SerialFormatSchema>