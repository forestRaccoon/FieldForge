import { z } from 'zod'

// =============================================================================
// ТИПЫ ДАННЫХ ПАРАМЕТРА
// =============================================================================
//
// type описывает, как значение закодировано на проводе в Modbus и CANopen.
// Для BACnet тип выводится из objectType/property, а type игнорируется.

export const MAX_VARIABLE_SIZE = 1024

export const BoolTypeSchema = z.object({ kind: z.literal('bool') }).strict()

export const IntTypeSchema = z
    .object({
        kind: z.literal('int'),
        size: z.union([z.literal(1), z.literal(2), z.literal(4)]),
        signed: z.boolean(),
    })
    .strict()

export const FloatTypeSchema = z
    .object({
        kind: z.literal('float'),
        size: z.union([z.literal(4), z.literal(8)]),
        /** Формат числа. Порядок байт задаётся отдельно (byteOrder). */
        format: z.literal('ieee754').default('ieee754'),
    })
    .strict()

export const StringTypeSchema = z
    .object({
        kind: z.literal('string'),
        encoding: z.enum(['ascii', 'utf8']),
        /** Максимальная длина в байтах. */
        maxSize: z.number().int().min(1).max(MAX_VARIABLE_SIZE),
    })
    .strict()

export const OctetsTypeSchema = z
    .object({
        kind: z.literal('octets'),
        maxSize: z.number().int().min(1).max(MAX_VARIABLE_SIZE),
    })
    .strict()

export const ParameterTypeSchema = z.discriminatedUnion('kind', [
    BoolTypeSchema,
    IntTypeSchema,
    FloatTypeSchema,
    StringTypeSchema,
    OctetsTypeSchema,
])

export type ParameterType = z.infer<typeof ParameterTypeSchema>
export type BoolType = z.infer<typeof BoolTypeSchema>
export type IntType = z.infer<typeof IntTypeSchema>
export type FloatType = z.infer<typeof FloatTypeSchema>
export type StringType = z.infer<typeof StringTypeSchema>
export type OctetsType = z.infer<typeof OctetsTypeSchema>

// =============================================================================
// ХЕЛПЕРЫ
// =============================================================================

export function getIntRange(type: IntType): { min: number; max: number } {
    const bits = type.size * 8
    return type.signed
        ? { min: -(2 ** (bits - 1)), max: 2 ** (bits - 1) - 1 }
        : { min: 0, max: 2 ** bits - 1 }
}

/** Ширина значения в битах (для проверки status.mode = 'bit'). */
export function getTypeBitWidth(type: ParameterType): number {
    switch (type.kind) {
        case 'bool':
            return 1
        case 'int':
        case 'float':
            return type.size * 8
        case 'string':
        case 'octets':
            return type.maxSize * 8
    }
}

/** Короткое имя для сообщений: uint16, int32, float32, bool, string[16]. */
export function describeType(type: ParameterType): string {
    switch (type.kind) {
        case 'bool':
            return 'bool'
        case 'int':
            return `${type.signed ? 'int' : 'uint'}${type.size * 8}`
        case 'float':
            return `float${type.size * 8}`
        case 'string':
            return `string[${type.maxSize}]`
        case 'octets':
            return `octets[${type.maxSize}]`
    }
}