import { z } from 'zod'
import {
    UuidSchema,
    SemverSchema,
    LocalizedSchema,
    ByteOrderSchema,
    SLAVE_ID_MIN,
    SLAVE_ID_MAX,
} from './common.schema'

// =============================================================================
// КОНСТАНТЫ
// =============================================================================

/** Версия схемы профиля, которую поддерживает эта реализация. */
export const PROFILE_SCHEMA_VERSION = '1.0'

/**
 * Регулярка для `code` профиля: `vendor.model` в нижнем регистре.
 * Разрешены только строчные латинские буквы, цифры и дефисы.
 * Минимум одна точка (разделитель vendor/model).
 */
export const CODE_REGEX = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/

/** Режимы управления двигателем (используется в поле `modes`). */
export const MOTOR_MODES = ['U/f', 'SVC', 'FVC', 'PMU/f', 'PMSVC', 'PMFVC'] as const
export type MotorMode = (typeof MOTOR_MODES)[number]

/** Типы данных Modbus-регистров. */
export const PARAMETER_TYPES = ['int16', 'uint16', 'int32', 'uint32', 'float32'] as const
export type ParameterType = (typeof PARAMETER_TYPES)[number]

/** Способы интерпретации значения параметра. */
export const VALUE_TYPES = ['enum', 'numeric', 'digits'] as const
export type ValueType = (typeof VALUE_TYPES)[number]

/** Режим редактирования: на ходу или только при остановленном приводе. */
export const EDIT_MODES = ['run', 'stop'] as const
export type EditMode = (typeof EDIT_MODES)[number]

/** Доступ: только чтение, только запись, чтение и запись. */
export const ACCESS_LEVELS = ['r', 'w', 'rw'] as const
export type AccessLevel = (typeof ACCESS_LEVELS)[number]

/** Протоколы связи, поддерживаемые устройством. */
/** Протоколы связи, поддерживаемые устройством. */
export const PROTOCOLS = [
    'modbus-rtu',
    'modbus-tcp',
    'profibus-dp',
    'can',
    'bacnet',
] as const
export type Protocol = (typeof PROTOCOLS)[number]
// =============================================================================
// УТИЛИТЫ ТИПОВ
// =============================================================================

/**
 * Сколько Modbus-регистров занимает параметр данного типа.
 * 16-битные занимают 1 регистр, 32-битные — 2.
 */
export function getRegisterCount(type: ParameterType): number {
    return type === 'int16' || type === 'uint16' ? 1 : 2
}

/**
 * Диапазон адресов, занимаемый параметром: [address, address + count - 1].
 */
export function getAddressRange(
    address: number,
    type: ParameterType
): [number, number] {
    const count = getRegisterCount(type)
    return [address, address + count - 1]
}

export type ConnectionRole = NonNullable<
    z.infer<typeof BaseParameterSchema>['connectionRole']
>
// =============================================================================
// DEFAULTS
// =============================================================================

const RtuDefaultsSchema = z.object({
    baudRate: z.number().int().positive(),
    dataBits: z.union([z.literal(7), z.literal(8)]),
    parity: z.enum(['none', 'even', 'odd']),
    stopBits: z.union([z.literal(1), z.literal(2)]),
})

const DefaultsSchema = z.object({
    slaveId: z.number().int().min(SLAVE_ID_MIN).max(SLAVE_ID_MAX),
    rtu: RtuDefaultsSchema,
    byteOrder: ByteOrderSchema,
})
export type ProfileDefaults = z.infer<typeof DefaultsSchema>

// =============================================================================
// ИДЕНТИФИКАЦИЯ
// =============================================================================

const FingerprintEntrySchema = z.object({
    address: z.number().int().nonnegative(),
    type: z.enum(PARAMETER_TYPES),
    expected: z.union([z.number(), z.array(z.number()).min(1)]),
})

const DeviceIdSchema = z.object({
    vendorName: z.string().min(1),
    productName: z.string().min(1),
})

const IdentificationSchema = z.object({
    deviceId: DeviceIdSchema,
    fingerprint: z.array(FingerprintEntrySchema).min(1).optional(),
})
export type ProfileIdentification = z.infer<typeof IdentificationSchema>

// =============================================================================
// STATUS
// =============================================================================

/**
 * Битовый режим: привод считается работающим, если установлен
 * хотя бы один из перечисленных битов в значении `runStatusKey`.
 */
const StatusBitSchema = z.object({
    runStatusKey: z.string().min(1),
    mode: z.literal('bit'),
    /**
     * Номера битов (0..15) в 16-битном значении.
     * Достаточно, чтобы был установлен хотя бы один из них.
     */
    data: z.array(z.number().int().min(0).max(15)).min(1),
})

/**
 * Режим значения: привод считается работающим, если значение
 * `runStatusKey` совпадает с любым из перечисленных.
 */
const StatusValueSchema = z.object({
    runStatusKey: z.string().min(1),
    mode: z.literal('value'),
    /** Значения регистра, при которых привод работает. */
    data: z.array(z.number()).min(1),
})

export const StatusSchema = z.discriminatedUnion('mode', [
    StatusBitSchema,
    StatusValueSchema,
])
export type ProfileStatus = z.infer<typeof StatusSchema>
// =============================================================================
// ГРУППЫ
// =============================================================================

const GroupSchema = z.object({
    id: z.string().min(1),
    name: LocalizedSchema,
    advanced: z.boolean().optional().default(false),
})
export type ProfileGroup = z.infer<typeof GroupSchema>

// =============================================================================
// ПАРАМЕТРЫ
// =============================================================================

const BaseParameterSchema = z.object({
    key: z.string().min(1),
    group: z.string().min(1),
    name: LocalizedSchema,
    address: z.number().int().nonnegative(),
    type: z.enum(PARAMETER_TYPES),
    access: z.enum(ACCESS_LEVELS),
    editMode: z.enum(EDIT_MODES),
    default: z.number(),
    modes: z.array(z.enum(MOTOR_MODES)).min(1).optional(),
    requiresReconnect: z.boolean().optional().default(false),
    connectionRole: z
        .enum([
            'slaveId',
            'rtu.baudRate',
            'rtu.dataBits',
            'rtu.parity',
            'rtu.stopBits',
        ])
        .optional(),
    description: LocalizedSchema.optional(),
})

/**
 * Схема одного разряда в digits-параметре.
 * position: 0 — единицы, 1 — десятки, 2 — сотни, 3 — тысячи, ...
 */
const DigitSpecSchema = z.object({
    position: z.number().int().min(0),
    name: LocalizedSchema,
    values: z.record(z.string(), LocalizedSchema),
})
export type DigitSpec = z.infer<typeof DigitSpecSchema>

// --- Три «чистых» object-схемы параметров (без superRefine) ------------------
// Требование z.discriminatedUnion: каждая ветка должна быть ZodObject.
// Все superRefine-проверки вынесены ниже, поверх union'а.

const EnumParameterObject = BaseParameterSchema.extend({
    valueType: z.literal('enum'),
    values: z.record(z.string(), LocalizedSchema),
})

const NumericParameterObject = BaseParameterSchema.extend({
    valueType: z.literal('numeric'),
    min: z.number(),
    max: z.number(),
    scale: z.number().positive().optional().default(1),
    unit: LocalizedSchema.optional(),
})

const DigitsParameterObject = BaseParameterSchema.extend({
    valueType: z.literal('digits'),
    digits: z.array(DigitSpecSchema).min(1),
})

// --- Discriminated union на «чистых» объектах --------------------------------

const ParameterSchemaBase = z.discriminatedUnion('valueType', [
    EnumParameterObject,
    NumericParameterObject,
    DigitsParameterObject,
])

// --- superRefine поверх union'а со всеми проверками ---------------------------

export const ParameterSchema = ParameterSchemaBase.superRefine((param, ctx) => {
    if (param.valueType === 'enum') {
        // Совместимость type × valueType
        if (param.type !== 'int16' && param.type !== 'uint16') {
            ctx.addIssue({
                code: 'custom',
                message: `enum совместим только с int16/uint16, получено ${param.type}`,
                path: ['type'],
            })
        }

        // values непустой
        if (Object.keys(param.values).length === 0) {
            ctx.addIssue({
                code: 'custom',
                message: 'values не может быть пустым',
                path: ['values'],
            })
        }

        // default ∈ values
        if (!(String(param.default) in param.values)) {
            ctx.addIssue({
                code: 'custom',
                message: `default=${param.default} отсутствует в values`,
                path: ['default'],
            })
        }
    }

    if (param.valueType === 'numeric') {
        // min < max
        if (param.min >= param.max) {
            ctx.addIssue({
                code: 'custom',
                message: `min (${param.min}) должен быть меньше max (${param.max})`,
                path: ['min'],
            })
        }

        // default ∈ [min, max]
        if (param.default < param.min || param.default > param.max) {
            ctx.addIssue({
                code: 'custom',
                message: `default=${param.default} вне диапазона [${param.min}, ${param.max}]`,
                path: ['default'],
            })
        }
    }

    if (param.valueType === 'digits') {
        // Совместимость type × valueType
        if (param.type !== 'uint16' && param.type !== 'uint32') {
            ctx.addIssue({
                code: 'custom',
                message: `digits совместим только с uint16/uint32, получено ${param.type}`,
                path: ['type'],
            })
        }

        // Уникальность position
        const positions = param.digits.map((d) => d.position)
        if (positions.length !== new Set(positions).size) {
            ctx.addIssue({
                code: 'custom',
                message: 'position должны быть уникальны',
                path: ['digits'],
            })
        }

        // Максимально допустимая позиция для типа
        const maxPosition = param.type === 'uint16' ? 4 : 9
        for (const d of param.digits) {
            if (d.position > maxPosition) {
                ctx.addIssue({
                    code: 'custom',
                    message: `position=${d.position} превышает допустимую для ${param.type} (макс ${maxPosition})`,
                    path: ['digits'],
                })
            }
        }
    }
})

export type ProfileParameter = z.infer<typeof ParameterSchema>

// =============================================================================
// СЕКЦИЯ
// =============================================================================

/**
 * Секция профиля: configuration, monitoring или communication.
 * Внутри — группы и параметры. Все параметры ссылаются на группы этой секции.
 */
const SectionSchema = z
    .object({
        groups: z.array(GroupSchema).min(1),
        parameters: z.array(ParameterSchema).min(1),
    })
    .superRefine((section, ctx) => {
        // 1. Уникальность id групп
        const groupIds = section.groups.map((g) => g.id)
        if (groupIds.length !== new Set(groupIds).size) {
            ctx.addIssue({
                code: 'custom',
                message: 'id групп должны быть уникальны',
                path: ['groups'],
            })
        }

        // 2. Уникальность key параметров
        const keys = section.parameters.map((p) => p.key)
        if (keys.length !== new Set(keys).size) {
            ctx.addIssue({
                code: 'custom',
                message: 'key параметров должны быть уникальны',
                path: ['parameters'],
            })
        }

        // 3. Ссылочная целостность group → groups[].id
        const groupIdSet = new Set(groupIds)
        for (const p of section.parameters) {
            if (!groupIdSet.has(p.group)) {
                ctx.addIssue({
                    code: 'custom',
                    message: `Параметр ${p.key} ссылается на несуществующую группу ${p.group}`,
                    path: ['parameters'],
                })
            }
        }

        // 4. Непересечение диапазонов адресов
        const ranges = section.parameters
            .map((p) => ({ key: p.key, range: getAddressRange(p.address, p.type) }))
            .sort((a, b) => a.range[0] - b.range[0])

        for (let i = 1; i < ranges.length; i++) {
            const prev = ranges[i - 1]
            const curr = ranges[i]
            if (curr.range[0] <= prev.range[1]) {
                ctx.addIssue({
                    code: 'custom',
                    message: `Пересечение адресов: ${prev.key} занимает [${prev.range[0]}-${prev.range[1]}], ${curr.key} начинается с ${curr.range[0]}`,
                    path: ['parameters'],
                })
            }
        }
    })

export type ProfileSection = z.infer<typeof SectionSchema>

// =============================================================================
// ПРОФИЛЬ УСТРОЙСТВА
// =============================================================================

/**
 * Схема профиля устройства.
 *
 * Проверки на уровне всего профиля:
 * - status.runStatusKey ссылается на существующий ключ в monitoring или communication
 * - целевой параметр имеет тип int16/uint16
 * - все параметры в секции monitoring имеют access = "r"
 */
export const ProfileSchema = z
    .object({
        schemaVersion: z.literal(PROFILE_SCHEMA_VERSION),
        id: UuidSchema,
        code: z.string().regex(CODE_REGEX, 'Ожидается vendor.model в нижнем регистре'),
        version: SemverSchema,
        vendor: z.string().min(1),
        model: z.string().min(1),
        type: LocalizedSchema,
        description: LocalizedSchema.optional(),
        protocols: z.array(z.enum(PROTOCOLS)).min(1),
        defaults: DefaultsSchema,
        identification: IdentificationSchema,
        status: StatusSchema.optional(),
        configuration: SectionSchema,
        monitoring: SectionSchema,
        communication: SectionSchema,
    })
    .superRefine((profile, ctx) => {
        // monitoring: все access = "r"
        for (const p of profile.monitoring.parameters) {
            if (p.access !== 'r') {
                ctx.addIssue({
                    code: 'custom',
                    message: `Параметр ${p.key} в monitoring должен иметь access="r", получено "${p.access}"`,
                    path: ['monitoring', 'parameters'],
                })
            }
        }

        // status.runStatusKey ссылается на monitoring или communication
        if (profile.status) {
            const monitoringKeys = new Set(profile.monitoring.parameters.map((p) => p.key))
            const communicationKeys = new Set(
                profile.communication.parameters.map((p) => p.key)
            )
            const targetKey = profile.status.runStatusKey

            let target: ProfileParameter | undefined
            if (monitoringKeys.has(targetKey)) {
                target = profile.monitoring.parameters.find((p) => p.key === targetKey)
            } else if (communicationKeys.has(targetKey)) {
                target = profile.communication.parameters.find((p) => p.key === targetKey)
            } else {
                ctx.addIssue({
                    code: 'custom',
                    message: `status.runStatusKey="${targetKey}" не найден ни в monitoring, ни в communication`,
                    path: ['status', 'runStatusKey'],
                })
                return
            }

            if (target && target.type !== 'int16' && target.type !== 'uint16') {
                ctx.addIssue({
                    code: 'custom',
                    message: `Целевой параметр ${targetKey} имеет тип ${target.type}; для runStatusKey допустимы int16/uint16`,
                    path: ['status', 'runStatusKey'],
                })
            }
        }
    })

export type Profile = z.infer<typeof ProfileSchema>

// =============================================================================
// КЛЮЧ ПРОФИЛЯ
// =============================================================================

/**
 * Ключ профиля — используется в проекте для ссылок и как имя файла в каталоге.
 * Формат: `code@version`, например `veda-mc.vf-101@1.0.0`.
 */
export function makeProfileKey(code: string, version: string): string {
    return `${code}@${version}`
}

export function getProfileKey(profile: Profile): string {
    return makeProfileKey(profile.code, profile.version)
}

/**
 * Парсит ключ профиля на code и version.
 * Возвращает null, если формат неверный.
 */
export function parseProfileKey(
    key: string
): { code: string; version: string } | null {
    const atIndex = key.lastIndexOf('@')
    if (atIndex <= 0 || atIndex === key.length - 1) return null

    const code = key.slice(0, atIndex)
    const version = key.slice(atIndex + 1)

    if (!CODE_REGEX.test(code)) return null
    if (!/^\d+\.\d+\.\d+$/.test(version)) return null

    return { code, version }
}