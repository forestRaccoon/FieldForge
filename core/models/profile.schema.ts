import { z } from 'zod'
import {
    UuidSchema,
    SemverSchema,
    LocalizedSchema,
    ByteOrderSchema,
    SerialFormatSchema,
    SlaveIdSchema,
    PortSchema,
    intOrHex,
    DEFAULT_BYTE_ORDER,
    type ByteOrder,
    type Localized,
} from './common.schema'
import {
    PROTOCOLS,
    PROTOCOL_FAMILIES,
    FAMILY_LABELS,
    getFamilies,
    isRawValueFamily,
    type ProtocolFamily,
} from './protocol'
import {
    ParameterTypeSchema,
    getIntRange,
    getTypeBitWidth,
    describeType,
    type ParameterType,
} from './type.schema'
import {
    ParameterAddressSchema,
    ModbusAddressSchema,
    CanopenAddressSchema,
    BacnetAddressSchema,
    getModbusSpan,
    getAddressFamilies,
    getBacnetValueClass,
    getBacnetObjectRole,
    isBacnetStringProperty,
    isBitArea,
    isReadOnlyArea,
    MODBUS_MAX_ADDRESS,
    MODBUS_MAX_READ_REGISTERS,
    BACNET_MAX_INSTANCE,
    type ModbusArea,
} from './address.schema'
import { decimalsOf, roundTo, isMultipleOf, hex } from './numeric'
import { formatZodIssues, readStringField, type SchemaIssue } from './issues'

// =============================================================================
// КОНСТАНТЫ
// =============================================================================

export const PROFILE_SCHEMA_VERSION = '2.0'

/** vendor.model: строчные латинские буквы, цифры, дефис; ровно одна точка. */
export const CODE_REGEX = /^[a-z0-9-]+\.[a-z0-9-]+$/

/** Конфигурация — настройки (и связи тоже), мониторинг — только чтение, управление — регистры команд и заданий. */
export const SECTION_NAMES = ['configuration', 'monitoring', 'control'] as const
export type SectionName = (typeof SECTION_NAMES)[number]

export const ACCESS_LEVELS = ['r', 'w', 'rw'] as const
export type AccessLevel = (typeof ACCESS_LEVELS)[number]

export const EDIT_MODES = ['run', 'stop'] as const
export type EditMode = (typeof EDIT_MODES)[number]

export const VALUE_TYPES = ['enum', 'numeric', 'digits', 'text', 'bytes'] as const
export type ValueType = (typeof VALUE_TYPES)[number]

export const CANOPEN_BITRATES = [10000, 20000, 50000, 125000, 250000, 500000, 800000, 1000000] as const

export const CONNECTION_ROLES = [
    'modbus.slaveId',
    'modbus.rtu.baudRate',
    'modbus.rtu.dataBits',
    'modbus.rtu.parity',
    'modbus.rtu.stopBits',
    'canopen.nodeId',
    'canopen.bitrate',
    'bacnet.deviceInstance',
    'bacnet.mstp.mac',
    'bacnet.mstp.baudRate',
] as const
export type ConnectionRole = (typeof CONNECTION_ROLES)[number]

/** address — запись меняет адрес устройства в проекте; link — настройки шины окружения. */
export const CONNECTION_ROLE_TARGET: Record<ConnectionRole, 'address' | 'link'> = {
    'modbus.slaveId': 'address',
    'modbus.rtu.baudRate': 'link',
    'modbus.rtu.dataBits': 'link',
    'modbus.rtu.parity': 'link',
    'modbus.rtu.stopBits': 'link',
    'canopen.nodeId': 'address',
    'canopen.bitrate': 'link',
    'bacnet.deviceInstance': 'address',
    'bacnet.mstp.mac': 'address',
    'bacnet.mstp.baudRate': 'link',
}
export const BACNET_MSTP_BAUD_RATES = [9600, 19200, 38400, 57600, 76800, 115200] as const

export function getConnectionRoleFamily(role: ConnectionRole): ProtocolFamily {
    return role.slice(0, role.indexOf('.')) as ProtocolFamily
}

export const MAX_DECIMALS = 10

/** Каноническое значение параметра: число в инженерных единицах или строка (text, bytes в hex). */
export type ParameterValue = number | string

// =============================================================================
// DEFAULTS
// =============================================================================

const ModbusDefaultsSchema = z
    .object({
        slaveId: SlaveIdSchema,
        /** Обязателен, если в protocols есть modbus-rtu. */
        rtu: SerialFormatSchema.optional(),
        byteOrder: ByteOrderSchema.default(() => ({ ...DEFAULT_BYTE_ORDER })),
        /** Предел устройства. Фактический предел = min(окружение, профиль). */
        maxReadRegisters: z.number().int().min(1).max(MODBUS_MAX_READ_REGISTERS).optional(),
        /**
         * Устройство поддерживает запись нескольких регистров (0x10): значения из 2+ регистров пишутся целиком.
         * Без этого — по одному регистру (0x06): её поддерживают все, но значение записывается частями.
         */
        writeMultipleRegisters: z.boolean().default(false),
    })
    .strict()

const CanopenDefaultsSchema = z
    .object({
        nodeId: z.number().int().min(1).max(127),
        bitrate: z
            .number()
            .int()
            .refine((v) => (CANOPEN_BITRATES as readonly number[]).includes(v), {
                message: `Допустимые скорости CiA: ${CANOPEN_BITRATES.join(', ')}`,
            }),
        /** Период heartbeat самого устройства, мс. */
        heartbeatMs: z.number().int().min(0).max(65535).optional(),
    })
    .strict()

const BacnetDefaultsSchema = z
    .object({
        /** Только для ручного добавления; при сканировании берётся фактический. */
        deviceInstance: z.number().int().min(0).max(BACNET_MAX_INSTANCE),
        /** Порт BACnet/IP устройства. */
        port: PortSchema.default(47808),
        /** Заводские настройки MS/TP. Обязательны, если в protocols есть bacnet-mstp. */
        mstp: z
            .object({
                mac: z.number().int().min(0).max(127),
                baudRate: z
                    .number()
                    .int()
                    .refine((v) => (BACNET_MSTP_BAUD_RATES as readonly number[]).includes(v), {
                        message: `Скорости MS/TP: ${BACNET_MSTP_BAUD_RATES.join(', ')}`,
                    }),
            })
            .strict()
            .optional(),
    })
    .strict()

const EthernetIpDefaultsSchema = z
    .object({
        /** Порт explicit messaging устройства. */
        port: PortSchema.default(44818),
    })
    .strict()

const DefaultsSchema = z
    .object({
        modbus: ModbusDefaultsSchema.optional(),
        canopen: CanopenDefaultsSchema.optional(),
        bacnet: BacnetDefaultsSchema.optional(),
        'ethernet-ip': EthernetIpDefaultsSchema.optional(),
    })
    .strict()
export type ProfileDefaults = z.infer<typeof DefaultsSchema>

// =============================================================================
// IDENTIFICATION
// =============================================================================

/**
 * Ожидаемое сырое значение с устройства (без scale и enumOffset).
 * Список — достаточно совпадения с любым элементом.
 */
const FingerprintExpectedSchema = z.union([
    z.number(),
    z.string(),
    z.array(z.number()).min(1),
    z.array(z.string()).min(1),
])
export type FingerprintExpected = z.infer<typeof FingerprintExpectedSchema>

function expectsString(expected: FingerprintExpected): boolean {
    return typeof expected === 'string' || (Array.isArray(expected) && typeof expected[0] === 'string')
}

const FingerprintBase = {
    expected: FingerprintExpectedSchema,
    /** Слабый признак: несовпадение не отвергает профиль, а только понижает его в списке кандидатов. */
    optional: z.boolean().default(false),
}

/** Для Modbus и CANopen: тип значения и вид expected согласованы. */
function checkTypedEntry(e: { type: ParameterType; expected: FingerprintExpected }, ctx: z.RefinementCtx): void {
    if (e.type.kind === 'octets') {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['type'], message: 'В fingerprint недопустим тип octets' })
        return
    }
    const wantString = e.type.kind === 'string'
    if (wantString !== expectsString(e.expected)) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['expected'],
            message: wantString
                ? 'Для type string expected — строка или список строк'
                : 'Для числового type expected — число или список чисел',
        })
    }
}

/** Хотя бы одна обязательная запись — иначе отпечаток подходит любому устройству. */
function fingerprintList<T extends z.ZodTypeAny>(entry: T) {
    return z
        .array(entry)
        .min(1)
        .refine((list) => list.some((e) => !(e as { optional: boolean }).optional), {
            message: 'Нужна хотя бы одна обязательная запись (optional: false)',
        })
}

const FingerprintEntrySchema = z
    .object({
        address: ModbusAddressSchema,
        type: ParameterTypeSchema,
        ...FingerprintBase,
    })
    .strict()
    .superRefine((e, ctx) => {
        checkTypedEntry(e, ctx)
        if (e.type.kind !== 'octets' && getModbusSpan(e.address.area, e.type) === null) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['address', 'area'],
                message: modbusPlacementError(e.address.area, e.type),
            })
        }
    })
export type FingerprintEntry = z.infer<typeof FingerprintEntrySchema>

const CanopenFingerprintEntrySchema = z
    .object({
        address: CanopenAddressSchema,
        type: ParameterTypeSchema,
        ...FingerprintBase,
    })
    .strict()
    .superRefine(checkTypedEntry)
export type CanopenFingerprintEntry = z.infer<typeof CanopenFingerprintEntrySchema>

/** Тип значения в BACnet задаёт объект: type не указывается. */
const BacnetFingerprintEntrySchema = z
    .object({
        address: BacnetAddressSchema,
        ...FingerprintBase,
    })
    .strict()
    .superRefine((e, ctx) => {
        const stringProperty = isBacnetStringProperty(e.address.property)
        if (stringProperty !== expectsString(e.expected)) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['expected'],
                message: stringProperty
                    ? `Свойство ${e.address.property} строковое: expected — строка или список строк`
                    : 'presentValue числовое: expected — число или список чисел',
            })
            return
        }
        if (!stringProperty && getBacnetValueClass(e.address.objectType) === 'binary') {
            const list: Array<number | string> = Array.isArray(e.expected) ? e.expected : [e.expected]
            if (list.some((v) => v !== 0 && v !== 1)) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ['expected'],
                    message: `${e.address.objectType} принимает только значения 0 и 1`,
                })
            }
        }
    })
export type BacnetFingerprintEntry = z.infer<typeof BacnetFingerprintEntrySchema>

const ModbusIdentificationSchema = z
    .object({
        /** Сравнивается без учёта регистра, пробелов по краям и завершающих \0. */
        deviceId: z
            .object({
                vendorName: z.string().trim().min(1),
                productName: z.string().trim().min(1),
            })
            .strict()
            .optional(),
        fingerprint: fingerprintList(FingerprintEntrySchema).optional(),
    })
    .strict()
    .refine((m) => m.deviceId !== undefined || m.fingerprint !== undefined, {
        message: 'Укажите deviceId и/или fingerprint',
    })

const CanopenIdentificationSchema = z
    .object({
        identityObject: z
            .object({
                vendorId: intOrHex(0, 0xffffffff),
                productCode: intOrHex(0, 0xffffffff),
                /** Сравнивается только старшая часть (major, биты 31..16). */
                revisionNumber: intOrHex(0, 0xffffffff).optional(),
            })
            .strict()
            .optional(),
        fingerprint: fingerprintList(CanopenFingerprintEntrySchema).optional(),
    })
    .strict()
    .refine((m) => m.identityObject !== undefined || m.fingerprint !== undefined, {
        message: 'Укажите identityObject и/или fingerprint',
    })

const BacnetIdentificationSchema = z
    .object({
        deviceObject: z
            .object({
                /** ASHRAE Vendor ID (не путать с CiA vendorId CANopen). */
                vendorId: z.number().int().min(0).max(65535),
                modelName: z.string().trim().min(1),
                /** Сравнивается по началу строки: "1." подходит к "1.0.3". */
                firmwareRevision: z.string().trim().min(1).optional(),
            })
            .strict()
            .optional(),
        fingerprint: fingerprintList(BacnetFingerprintEntrySchema).optional(),
    })
    .strict()
    .refine((m) => m.deviceObject !== undefined || m.fingerprint !== undefined, {
        message: 'Укажите deviceObject и/или fingerprint',
    })

/** Identity object CIP (класс 0x01): vendor ID, device type, product code. */
const EthernetIpIdentificationSchema = z
    .object({
        vendorId: z.number().int().min(0).max(0xffff),
        deviceType: z.number().int().min(0).max(0xffff).optional(),
        productCode: z.number().int().min(0).max(0xffff).optional(),
    })
    .strict()

const IdentificationSchema = z
    .object({
        modbus: ModbusIdentificationSchema.optional(),
        canopen: CanopenIdentificationSchema.optional(),
        bacnet: BacnetIdentificationSchema.optional(),
        'ethernet-ip': EthernetIpIdentificationSchema.optional(),
    })
    .strict()
export type ProfileIdentification = z.infer<typeof IdentificationSchema>

// =============================================================================
// STATUS
// =============================================================================

const StatusConditionShape = {
    /** key параметра, по которому определяется состояние. */
    source: z.string().min(1),
    /** bit — условие выполнено, если установлен любой из битов data; value — если значение входит в data. */
    mode: z.enum(['bit', 'value']),
    /** Канонические значения (после enumOffset). */
    data: z.array(z.number().int()).min(1),
}

export const StatusSchema = z
    .object({
        ...StatusConditionShape,
        /** Авария: условие того же вида; code — параметр с кодом текущей аварии (его варианты — расшифровка). */
        fault: z
            .object({ ...StatusConditionShape, code: z.string().min(1).optional() })
            .strict()
            .optional(),
    })
    .strict()
export type ProfileStatus = z.infer<typeof StatusSchema>
export type ProfileStatusCondition = Pick<ProfileStatus, 'source' | 'mode' | 'data'>

/** Условие статуса выполнено для прочитанного значения источника. */
export function matchesStatusCondition(c: ProfileStatusCondition, value: number): boolean {
    return c.mode === 'bit' ? c.data.some((bit) => Math.floor(value / 2 ** bit) % 2 === 1) : c.data.includes(value)
}

// =============================================================================
// ГРУППЫ
// =============================================================================

const GroupSchema = z
    .object({
        id: z.string().min(1),
        name: LocalizedSchema,
    })
    .strict()
export type ProfileGroup = z.infer<typeof GroupSchema>

// =============================================================================
// ПАРАМЕТРЫ
// =============================================================================

/** Настройки последовательной линии, на которые переходит устройство после записи значения (код 6 → 19200). */
const LinkValueSchema = SerialFormatSchema.partial()
    .strict()
    .refine((v) => Object.keys(v).length > 0, { message: 'Укажите хотя бы одну настройку линии' })
export type LinkValue = z.infer<typeof LinkValueSchema>

const ParameterBase = {
    /** Уникален на весь профиль. */
    key: z.string().min(1).max(64),
    group: z.string().min(1),
    name: LocalizedSchema,
    description: LocalizedSchema.optional(),
    address: ParameterAddressSchema,
    /** Кодирование на проводе для Modbus и CANopen. Для BACnet игнорируется. */
    type: ParameterTypeSchema,
    access: z.enum(ACCESS_LEVELS),
    editMode: z.enum(EDIT_MODES).default('run'),
    connectionRole: z.enum(CONNECTION_ROLES).optional(),
    /** Параметр связи (адрес, скорость, формат, IP, маска, шлюз, сеть): у каждого устройства свой — не входит в шаблоны,
     *  копирование настроек и пакетную запись. Параметры с connectionRole — параметры связи и без этого флага. */
    connection: z.boolean().optional(),
    /**
     * Параметр меняет настройки линии (скорость, формат): значение → новые настройки. После записи приложение
     * предлагает перевести порт на них. Параметр с linkValues — параметр связи.
     */
    linkValues: z.record(z.string(), LinkValueSchema).optional(),
    /** Значение записывает автонастройка двигателя (сопротивления, индуктивности): при сверке с проектом — отдельно. */
    autotune: z.boolean().optional(),
    /**
     * Команда, а не настройка (сброс к заводским, автонастройка, перезапуск): значение запускает действие на приводе.
     * Не сохраняется в проекте, не сверяется, не входит в шаблоны и копирование настроек — иначе их запись повторила бы действие.
     */
    action: z.boolean().optional(),
}

const DigitSpecSchema = z
    .object({
        position: z.number().int().min(0).max(9),
        name: LocalizedSchema,
        values: z.record(z.string(), LocalizedSchema),
    })
    .strict()
export type DigitSpec = z.infer<typeof DigitSpecSchema>

const EnumParameterObject = z
    .object({
        ...ParameterBase,
        valueType: z.literal('enum'),
        values: z.record(z.string(), LocalizedSchema),
        default: z.number().int().optional(),
    })
    .strict()

/**
 * Условие на значение другого параметра того же устройства (каноническое: после scale, без enumOffset):
 * список допустимых значений или диапазон [min, max].
 */
export const VariantConditionSchema = z.union([
    z.array(z.number().finite()).min(1),
    z
        .object({ min: z.number().finite().optional(), max: z.number().finite().optional() })
        .strict()
        .refine((r) => r.min !== undefined || r.max !== undefined, { message: 'Укажите min и/или max' }),
])
export type VariantCondition = z.infer<typeof VariantConditionSchema>

/**
 * Масштаб, единица, пределы и заводское значение, зависящие от других параметров (типоразмер привода, шаг рампы,
 * единицы процесса).
 * Срабатывает первый вариант, все условия которого выполнены; иначе действуют поля самого параметра.
 */
const NumericVariantSchema = z
    .object({
        when: z
            .record(z.string().min(1), VariantConditionSchema)
            .refine((w) => Object.keys(w).length > 0, { message: 'Нужно хотя бы одно условие' }),
        scale: z.number().positive().finite().optional(),
        decimals: z.number().int().min(0).max(MAX_DECIMALS).optional(),
        unit: LocalizedSchema.optional(),
        min: z.number().finite().optional(),
        max: z.number().finite().optional(),
        /** Заводское значение, если оно зависит от модели (мощность ПЧ, тип нагрузки G/P). */
        default: z.number().finite().optional(),
    })
    .strict()
export type NumericVariant = z.infer<typeof NumericVariantSchema>

const NumericParameterObject = z
    .object({
        ...ParameterBase,
        valueType: z.literal('numeric'),
        /** Все значения в инженерных единицах. Без min/max — диапазон из type и scale. */
        min: z.number().finite().optional(),
        max: z.number().finite().optional(),
        /** Инженерное = сырое × scale (Modbus, CANopen). По умолчанию 1. */
        scale: z.number().positive().finite().optional(),
        /** Знаков после запятой при отображении. По умолчанию — из scale (для int). */
        decimals: z.number().int().min(0).max(MAX_DECIMALS).optional(),
        unit: LocalizedSchema.optional(),
        default: z.number().finite().optional(),
        variants: z.array(NumericVariantSchema).min(1).optional(),
    })
    .strict()

const DigitsParameterObject = z
    .object({
        ...ParameterBase,
        valueType: z.literal('digits'),
        /** Основание разрядов: 10 — «Единицы/Десятки» десятичного числа, 16 — полубайты (0x11). */
        radix: z.union([z.literal(10), z.literal(16)]).default(10),
        digits: z.array(DigitSpecSchema).min(1),
        default: z.number().int().nonnegative().optional(),
    })
    .strict()

const TextParameterObject = z
    .object({
        ...ParameterBase,
        valueType: z.literal('text'),
        default: z.string().optional(),
    })
    .strict()

const BytesParameterObject = z
    .object({
        ...ParameterBase,
        valueType: z.literal('bytes'),
    })
    .strict()

const ParameterUnion = z.discriminatedUnion('valueType', [
    EnumParameterObject,
    NumericParameterObject,
    DigitsParameterObject,
    TextParameterObject,
    BytesParameterObject,
])

export const ParameterSchema = ParameterUnion.superRefine(checkParameter)

export type ProfileParameter = z.infer<typeof ParameterSchema>
export type EnumParameter = Extract<ProfileParameter, { valueType: 'enum' }>
export type NumericParameter = Extract<ProfileParameter, { valueType: 'numeric' }>
export type DigitsParameter = Extract<ProfileParameter, { valueType: 'digits' }>
export type TextParameter = Extract<ProfileParameter, { valueType: 'text' }>
export type BytesParameter = Extract<ProfileParameter, { valueType: 'bytes' }>

// =============================================================================
// СЕКЦИЯ
// =============================================================================

const SectionSchema = z
    .object({
        groups: z.array(GroupSchema).default([]),
        parameters: z.array(ParameterSchema).default([]),
    })
    .strict()
    .superRefine((section, ctx) => {
        const ids = new Set<string>()
        section.groups.forEach((g, i) => {
            if (ids.has(g.id)) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ['groups', i, 'id'],
                    message: `id группы "${g.id}" повторяется`,
                })
            }
            ids.add(g.id)
        })
        section.parameters.forEach((p, i) => {
            if (!ids.has(p.group)) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ['parameters', i, 'group'],
                    message: `Группа "${p.group}" не объявлена в этой секции`,
                })
            }
        })
    })
export type ProfileSection = z.infer<typeof SectionSchema>

// =============================================================================
// БЫСТРЫЙ ЗАПУСК: шаги мастера ввода в эксплуатацию
// =============================================================================

/** Шаги, названия и порядок которых знает приложение; шаг со своим id — с title. */
export const COMMISSIONING_STEPS = [
    'prepare',
    'motor',
    'autotune',
    'commands',
    'reference',
    'limits',
    'io',
    'protection',
    'communication',
] as const
export type CommissioningStepId = (typeof COMMISSIONING_STEPS)[number]

/** Роли параметров для проверок мастера: шильдик двигателя и номинальный ток ПЧ. */
export const COMMISSIONING_ROLES = [
    'motor.ratedPower',
    'motor.ratedVoltage',
    'motor.ratedCurrent',
    'motor.ratedFrequency',
    'motor.ratedSpeed',
    'motor.cosPhi',
    'drive.ratedCurrent',
] as const
export type CommissioningRole = (typeof COMMISSIONING_ROLES)[number]

/** Показать, только если другие параметры имеют нужные значения (все условия сразу). */
const CommissioningWhenSchema = z
    .record(z.string().min(1), VariantConditionSchema)
    .refine((w) => Object.keys(w).length > 0, { message: 'Нужно хотя бы одно условие' })

const CommissioningFieldSchema = z.union([
    z.string().min(1),
    z.object({ key: z.string().min(1), when: CommissioningWhenSchema }).strict(),
])
export type CommissioningField = z.infer<typeof CommissioningFieldSchema>

/** Готовый набор значений нескольких полей шага: «0–10 В», «4–20 мА». */
const CommissioningPresetSchema = z
    .object({
        label: LocalizedSchema,
        hint: LocalizedSchema.optional(),
        values: z
            .record(z.string().min(1), z.number().finite())
            .refine((v) => Object.keys(v).length > 0, { message: 'Укажите хотя бы одно значение' }),
    })
    .strict()
export type CommissioningPreset = z.infer<typeof CommissioningPresetSchema>

/** Значения параметра, которые у разных ПЧ означают одно и то же: «выбег», «клеммы», «с вращением». */
const ValueSetSchema = z.array(z.number().finite()).min(1)

/** Клемма на схеме: подпись как на ПЧ и параметр её функции. */
const TerminalSchema = z.object({ label: z.string().min(1).max(16), key: z.string().min(1) }).strict()

/** Клемма команды: постоянная («DI1») или та, которой сейчас назначена функция (значения параметров клемм). */
const WiringTerminalSchema = z.union([z.string().min(1).max(16), z.object({ functions: ValueSetSchema }).strict()])
export type WiringTerminal = z.infer<typeof WiringTerminalSchema>

const WiringModeSchema = z
    .object({
        values: ValueSetSchema,
        forward: WiringTerminalSchema,
        reverse: WiringTerminalSchema.optional(),
        stop: WiringTerminalSchema.optional(),
    })
    .strict()

const DiagramWhen = { when: CommissioningWhenSchema.optional() }

/** Защиты, названия которых знает приложение. */
export const PROTECTIONS = ['inputPhase', 'outputPhase', 'overvoltage', 'overload', 'signalLoss', 'link'] as const
export type Protection = (typeof PROTECTIONS)[number]

/** Строка списка защит: параметр включения или реакции; у digits — разряд. */
const ProtectionItemSchema = z
    .object({
        what: z.enum(PROTECTIONS),
        key: z.string().min(1),
        digit: z.number().int().min(0).max(9).optional(),
        /** Значения «защита не действует» (у digits — значения разряда). */
        off: ValueSetSchema.optional(),
        /** Время срабатывания (numeric): 0 — защита не действует. */
        timeout: z.string().min(1).optional(),
        ...DiagramWhen,
    })
    .strict()

/**
 * Живые схемы шага. Рисует их приложение, профиль только говорит, какие параметры куда подставить:
 * у ПЧ разные параметры, а картинка одна. Параметры схемы читаются вместе с полями шага.
 */
const CommissioningDiagramSchema = z.discriminatedUnion('kind', [
    /** Шильдик — по ролям motor.* из commissioning.roles, плюс схема соединения обмоток. */
    z.object({ kind: z.literal('nameplate'), ...DiagramWhen }).strict(),
    z
        .object({
            kind: z.literal('autotune'),
            ...DiagramWhen,
            key: z.string().min(1),
            rotating: ValueSetSchema.optional(),
            static: ValueSetSchema.optional(),
        })
        .strict(),
    /** Откуда команды пуска; при управлении с клемм — подключение кнопок (2- или 3-проводное). */
    z
        .object({
            kind: z.literal('source'),
            ...DiagramWhen,
            key: z.string().min(1),
            keypad: ValueSetSchema.optional(),
            terminals: ValueSetSchema.optional(),
            network: ValueSetSchema.optional(),
            wiring: z
                .object({
                    key: z.string().min(1),
                    common: z.string().min(1).max(16),
                    inputs: z.array(TerminalSchema).optional(),
                    twoWire: WiringModeSchema,
                    threeWire: WiringModeSchema.optional(),
                })
                .strict()
                .optional(),
        })
        .strict(),
    /** Масштаб аналогового входа: две точки «сигнал → задание»; за ними — значение крайней точки. */
    z
        .object({
            kind: z.literal('analog'),
            ...DiagramWhen,
            label: z.string().min(1).max(16),
            unit: z.enum(['V', 'mA']),
            range: z.tuple([z.number().finite(), z.number().finite()]),
            inputMin: z.string().min(1),
            inputMax: z.string().min(1),
            /** Точки задания — в процентах (100 % — frequency) или сразу частотой (ATV: LSP и HSP). */
            output: z.enum(['percent', 'frequency']).default('percent'),
            outputMin: z.string().min(1).optional(),
            outputMax: z.string().min(1).optional(),
            frequency: z.string().min(1).optional(),
        })
        .strict(),
    /** Разгон, работа, торможение или выбег; время в параметрах — до base (по умолчанию до максимальной частоты). */
    z
        .object({
            kind: z.literal('ramp'),
            ...DiagramWhen,
            maxFrequency: z.string().min(1),
            highSpeed: z.string().min(1).optional(),
            lowSpeed: z.string().min(1).optional(),
            base: z.string().min(1).optional(),
            accel: z.string().min(1),
            decel: z.string().min(1),
            stop: z.object({ key: z.string().min(1), coast: ValueSetSchema }).strict().optional(),
        })
        .strict(),
    /** Клеммник: функции входов и выходов. */
    z
        .object({
            kind: z.literal('terminals'),
            ...DiagramWhen,
            inputs: z.array(TerminalSchema).optional(),
            outputs: z.array(TerminalSchema).optional(),
        })
        .strict(),
    /** Режим управления, тип нагрузки и двигателя: что выбрано и что из этого следует. */
    z
        .object({
            kind: z.literal('control'),
            ...DiagramWhen,
            mode: z
                .object({ key: z.string().min(1), vf: ValueSetSchema.optional(), sensorless: ValueSetSchema.optional(), encoder: ValueSetSchema.optional() })
                .strict()
                .optional(),
            load: z.object({ key: z.string().min(1), constant: ValueSetSchema.optional(), variable: ValueSetSchema.optional() }).strict().optional(),
            motor: z.object({ key: z.string().min(1), induction: ValueSetSchema.optional(), synchronous: ValueSetSchema.optional() }).strict().optional(),
        })
        .strict(),
    /** Защиты (включена ли, чем отвечает) и автосброс ошибок: число попыток или «да/нет» и срок. */
    z
        .object({
            kind: z.literal('protection'),
            ...DiagramWhen,
            items: z.array(ProtectionItemSchema).optional(),
            reset: z
                .object({
                    count: z.string().min(1).optional(),
                    enable: z.object({ key: z.string().min(1), on: ValueSetSchema }).strict().optional(),
                    interval: z.string().min(1).optional(),
                    limit: z.string().min(1).optional(),
                })
                .strict()
                .optional(),
        })
        .strict(),
    /** Линия RS-485: адрес и настройки линии ПЧ (параметры с linkValues) против порта проекта, терминаторы. */
    z
        .object({
            kind: z.literal('link'),
            ...DiagramWhen,
            address: z.string().min(1),
            baudRate: z.string().min(1).optional(),
            format: z.string().min(1).optional(),
            timeout: z.string().min(1).optional(),
            /** Клеммы линии на ПЧ, как на корпусе: «485+», «485−». */
            terminals: z.tuple([z.string().min(1).max(16), z.string().min(1).max(16)]).optional(),
        })
        .strict(),
])
export type CommissioningDiagram = z.infer<typeof CommissioningDiagramSchema>

const CommissioningStepSchema = z
    .object({
        id: z.string().regex(/^[a-z][a-zA-Z0-9-]*$/, 'id шага: латиница, цифры и дефис').max(64),
        title: LocalizedSchema.optional(),
        description: LocalizedSchema.optional(),
        when: CommissioningWhenSchema.optional(),
        fields: z.array(CommissioningFieldSchema).min(1),
        presets: z.array(CommissioningPresetSchema).optional(),
        diagrams: z.array(CommissioningDiagramSchema).optional(),
    })
    .strict()
export type CommissioningStep = z.infer<typeof CommissioningStepSchema>

const CommissioningSchema = z
    .object({
        steps: z.array(CommissioningStepSchema).min(1),
        roles: z.record(z.enum(COMMISSIONING_ROLES), z.string().min(1)).optional(),
    })
    .strict()
export type Commissioning = z.infer<typeof CommissioningSchema>

export function getFieldKey(field: CommissioningField): string {
    return typeof field === 'string' ? field : field.key
}

/** Параметры, которые показывает схема (без условия when): читаются при открытии мастера. */
export function getDiagramKeys(d: CommissioningDiagram): string[] {
    const keys: (string | undefined)[] = []
    switch (d.kind) {
        case 'nameplate':
            break
        case 'autotune':
            keys.push(d.key)
            break
        case 'source':
            keys.push(d.key, d.wiring?.key, ...(d.wiring?.inputs ?? []).map((t) => t.key))
            break
        case 'analog':
            keys.push(d.inputMin, d.inputMax, d.outputMin, d.outputMax, d.frequency)
            break
        case 'ramp':
            keys.push(d.maxFrequency, d.highSpeed, d.lowSpeed, d.base, d.accel, d.decel, d.stop?.key)
            break
        case 'terminals':
            keys.push(...[...(d.inputs ?? []), ...(d.outputs ?? [])].map((t) => t.key))
            break
        case 'control':
            keys.push(d.mode?.key, d.load?.key, d.motor?.key)
            break
        case 'protection':
            for (const item of d.items ?? []) keys.push(item.key, item.timeout, ...Object.keys(item.when ?? {}))
            keys.push(d.reset?.count, d.reset?.enable?.key, d.reset?.interval, d.reset?.limit)
            break
        case 'link':
            keys.push(d.address, d.baudRate, d.format, d.timeout)
            break
    }
    return [...new Set(keys.filter((k): k is string => k !== undefined))]
}

// =============================================================================
// ПРОФИЛЬ
// =============================================================================

/** Вид оборудования: по нему выбирается обозначение на схеме и раздел меню добавления. */
export const DEVICE_CATEGORIES = ['vfd', 'valve'] as const
export type DeviceCategory = (typeof DEVICE_CATEGORIES)[number]

const ProfileObjectSchema = z
    .object({
        schemaVersion: z.literal(PROFILE_SCHEMA_VERSION),
        id: UuidSchema,
        code: z
            .string()
            .regex(CODE_REGEX, 'Ожидается code вида vendor.model: строчные латинские буквы, цифры и дефис'),
        version: SemverSchema,
        vendor: z.string().min(1),
        model: z.string().min(1),
        type: LocalizedSchema,
        /** Профили без поля — ПЧ (так были описаны все профили до появления задвижек). */
        category: z.enum(DEVICE_CATEGORIES).default('vfd'),
        description: LocalizedSchema.optional(),
        protocols: z.array(z.enum(PROTOCOLS)).min(1),
        defaults: DefaultsSchema,
        identification: IdentificationSchema.default({}),
        status: StatusSchema.optional(),
        configuration: SectionSchema.default({}),
        monitoring: SectionSchema.default({}),
        control: SectionSchema.default({}),
        commissioning: CommissioningSchema.optional(),
    })
    .strict()

/**
 * Профили до появления «Управления» держали параметры связи в разделе communication. Это настройки —
 * они переходят в configuration (группы с тем же id объединяются).
 */
function migrateLegacySections(input: unknown): unknown {
    if (!input || typeof input !== 'object' || !('communication' in input)) return input
    const { communication, ...rest } = input as Record<string, unknown>
    const legacy = (communication ?? {}) as { groups?: { id?: unknown }[]; parameters?: unknown[] }
    const config = (rest.configuration ?? {}) as { groups?: { id?: unknown }[]; parameters?: unknown[] }
    const ids = new Set((config.groups ?? []).map((g) => g?.id))
    return {
        ...rest,
        configuration: {
            ...config,
            groups: [...(config.groups ?? []), ...(legacy.groups ?? []).filter((g) => !ids.has(g?.id))],
            parameters: [...(config.parameters ?? []), ...(legacy.parameters ?? [])],
        },
    }
}

export const ProfileSchema = z.preprocess(migrateLegacySections, ProfileObjectSchema.superRefine(checkProfile))

/** Тип выводится из объекта без superRefine — так нет циклической ссылки. */
export type Profile = z.infer<typeof ProfileObjectSchema>
/** Профиль в том виде, как он записан в файле (до разбора hex-строк и подстановки значений по умолчанию). */
export type ProfileInput = z.input<typeof ProfileObjectSchema>
// =============================================================================
// ПРОВЕРКИ ПАРАМЕТРА
// =============================================================================

type Path = (string | number)[]
type Add = (path: Path, message: string) => void
type RawParameter = z.infer<typeof ParameterUnion>

function adder(ctx: z.RefinementCtx): Add {
    return (path, message) => ctx.addIssue({ code: z.ZodIssueCode.custom, path, message })
}

function hasOwn(obj: object, key: string): boolean {
    return Object.prototype.hasOwnProperty.call(obj, key)
}

function isAscii(s: string): boolean {
    for (let i = 0; i < s.length; i++) {
        if (s.charCodeAt(i) > 0x7f) return false
    }
    return true
}

const INT_KEY_RE = /^-?\d+$/

const VALUE_TYPE_COMPAT: Record<ValueType, { accepts: (t: ParameterType) => boolean; hint: string }> = {
    enum: { accepts: (t) => t.kind === 'int' || t.kind === 'bool', hint: 'int или bool' },
    numeric: { accepts: (t) => t.kind === 'int' || t.kind === 'float', hint: 'int или float' },
    digits: { accepts: (t) => t.kind === 'int' && !t.signed, hint: 'беззнаковый int' },
    text: { accepts: (t) => t.kind === 'string', hint: 'string' },
    bytes: { accepts: (t) => t.kind === 'octets', hint: 'octets' },
}

function modbusPlacementError(area: ModbusArea, type: ParameterType): string {
    if (isBitArea(area)) return `В области ${area} допустим только type bool, получено ${describeType(type)}`
    if (type.kind === 'bool') return 'type bool размещается только в областях coil и discrete'
    return `${describeType(type)} нельзя разместить в регистрах Modbus: минимальный размер 2 байта`
}

function checkParameter(p: RawParameter, ctx: z.RefinementCtx): void {
    const add = adder(ctx)
    const compat = VALUE_TYPE_COMPAT[p.valueType]
    if (!compat.accepts(p.type)) {
        add(['type'], `valueType "${p.valueType}" требует type ${compat.hint}, получено ${describeType(p.type)}`)
        return
    }

    switch (p.valueType) {
        case 'enum':
            checkEnum(p, add)
            break
        case 'numeric':
            checkNumeric(p, add)
            p.variants?.forEach((v, i) => {
                const { when: _when, ...overrides } = v
                const merged = { ...p, ...overrides, default: v.default }
                checkNumeric(merged, (path, message) => add(['variants', i, ...path], message))
            })
            break
        case 'digits':
            checkDigits(p, add)
            break
        case 'text':
            checkText(p, add)
            break
        case 'bytes':
            break
    }

    checkModbusAddress(p, add)
    checkBacnetAddress(p, add)
}

function checkEnum(p: Extract<RawParameter, { valueType: 'enum' }>, add: Add): void {
    const range = p.type.kind === 'int' ? getIntRange(p.type) : { min: 0, max: 1 }
    const keys = Object.keys(p.values)
    if (keys.length === 0) add(['values'], 'values не может быть пустым')

    for (const k of keys) {
        if (!INT_KEY_RE.test(k)) {
            add(['values', k], `Ключ "${k}" должен быть целым числом`)
            continue
        }
        const v = Number(k)
        if (v < range.min || v > range.max) {
            add(['values', k], `Значение ${v} вне диапазона ${describeType(p.type)}: ${range.min}…${range.max}`)
        }
    }

    if (p.default !== undefined && !hasOwn(p.values, String(p.default))) {
        add(['default'], `default=${p.default} отсутствует в values`)
    }
}

function checkNumeric(p: Extract<RawParameter, { valueType: 'numeric' }>, add: Add): void {
    const fields: Array<[string, number | undefined]> = [
        ['min', p.min],
        ['max', p.max],
        ['default', p.default],
    ]

    if (p.type.kind === 'int') {
        const scale = p.scale ?? 1
        const d = decimalsOf(scale)
        const raw = getIntRange(p.type)
        const lo = roundTo(raw.min * scale, d)
        const hi = roundTo(raw.max * scale, d)
        for (const [field, v] of fields) {
            if (v === undefined) continue
            if (v < lo || v > hi) {
                add([field], `${field}=${v} не помещается в ${describeType(p.type)} при scale=${scale}: допустимо ${lo}…${hi}`)
            } else if (!isMultipleOf(v, scale)) {
                add([field], `${field}=${v} не кратно шагу scale=${scale}`)
            }
        }
    }

    if (p.min !== undefined && p.max !== undefined && p.min >= p.max) {
        add(['min'], `min (${p.min}) должен быть меньше max (${p.max})`)
    }
    if (p.default !== undefined) {
        if (p.min !== undefined && p.default < p.min) add(['default'], `default=${p.default} меньше min=${p.min}`)
        if (p.max !== undefined && p.default > p.max) add(['default'], `default=${p.default} больше max=${p.max}`)
    }
}

function checkDigits(p: Extract<RawParameter, { valueType: 'digits' }>, add: Add): void {
    if (p.type.kind !== 'int') return
    const rawMax = getIntRange(p.type).max
    const radix = p.radix ?? 10
    const maxPosition = rawMax.toString(radix).length - 1
    const positions = new Set<number>()
    let composedMax = 0

    p.digits.forEach((d, i) => {
        if (positions.has(d.position)) add(['digits', i, 'position'], `Разряд ${d.position} описан дважды`)
        positions.add(d.position)

        if (d.position > maxPosition) {
            add(['digits', i, 'position'], `Разряд ${d.position} не помещается в ${describeType(p.type)} (максимум ${maxPosition})`)
        }

        const keys = Object.keys(d.values)
        if (keys.length === 0) add(['digits', i, 'values'], 'values разряда не может быть пустым')

        let digitMax = 0
        for (const k of keys) {
            if (!/^\d{1,2}$/.test(k) || Number(k) >= radix) {
                add(['digits', i, 'values', k], `Значение разряда — число 0–${radix - 1}, получено "${k}"`)
            } else digitMax = Math.max(digitMax, Number(k))
        }
        composedMax += digitMax * radix ** d.position
    })

    if (composedMax > rawMax) {
        add(['digits'], `Максимальная комбинация разрядов ${composedMax} не помещается в ${describeType(p.type)} (максимум ${rawMax})`)
    }

    if (p.default !== undefined) {
        if (p.default > rawMax) {
            add(['default'], `default=${p.default} больше максимума ${describeType(p.type)} (${rawMax})`)
        } else {
            const bad = findInvalidDigit(p, p.default)
            if (bad) add(['default'], `default=${p.default}: в разряде ${bad.position} значение ${bad.digit} не описано`)
        }
    }
}

function checkText(p: Extract<RawParameter, { valueType: 'text' }>, add: Add): void {
    if (p.default === undefined || p.type.kind !== 'string') return
    if (p.type.encoding === 'ascii' && !isAscii(p.default)) {
        add(['default'], 'default содержит символы вне ASCII')
        return
    }
    const size = new TextEncoder().encode(p.default).length
    if (size > p.type.maxSize) add(['default'], `Длина default ${size} байт больше maxSize=${p.type.maxSize}`)
}

function checkModbusAddress(p: RawParameter, add: Add): void {
    const mb = p.address.modbus
    if (!mb) return

    const span = getModbusSpan(mb.area, p.type)
    if (span === null) {
        add(['address', 'modbus', 'area'], modbusPlacementError(mb.area, p.type))
    } else {
        if (mb.register + span - 1 > MODBUS_MAX_ADDRESS) {
            add(['address', 'modbus', 'register'], `Значение занимает ${span} адр. и выходит за 0xFFFF`)
        }
        if (!isBitArea(mb.area) && span > MODBUS_MAX_READ_REGISTERS) {
            add(['type'], `Значение занимает ${span} регистров: больше ${MODBUS_MAX_READ_REGISTERS}, не читается одним запросом`)
        }
    }

    if (isReadOnlyArea(mb.area) && p.access !== 'r') {
        add(['access'], `Область ${mb.area} доступна только для чтения: access должен быть "r"`)
    }
}

function checkBacnetAddress(p: RawParameter, add: Add): void {
    const bn = p.address.bacnet
    if (!bn) return

    const role = getBacnetObjectRole(bn.objectType)
    const valueClass = getBacnetValueClass(bn.objectType)

    if ((role === 'input' || role === 'device') && p.access !== 'r') {
        add(['access'], `BACnet ${bn.objectType} допускает только access "r", получено "${p.access}"`)
    }

    if (isBacnetStringProperty(bn.property)) {
        if (p.valueType !== 'text') {
            add(['valueType'], `BACnet-свойство ${bn.property} строковое: нужен valueType "text"`)
        } else if (p.access !== 'r') {
            add(['access'], `BACnet-свойство ${bn.property} пока поддерживается только для чтения`)
        }
    } else {
        const expected = valueClass === 'analog' ? 'numeric' : 'enum'
        if (p.valueType !== expected) {
            add(['valueType'], `${bn.objectType}.presentValue требует valueType "${expected}"`)
        } else if (p.valueType === 'enum') {
            if (valueClass === 'binary') {
                for (const k of Object.keys(p.values)) {
                    if (k !== '0' && k !== '1') add(['values', k], `${bn.objectType} принимает только значения 0 и 1`)
                }
            }
            if (valueClass === 'multiState') {
                const offset = bn.enumOffset ?? 0
                const check = (v: number, path: Path) => {
                    if (v + offset < 1) {
                        add(
                            path,
                            `На BACnet значение ${v}${offset ? ` + enumOffset ${offset}` : ''} = ${v + offset}: ` +
                            'состояния multiState нумеруются с 1, укажите enumOffset'
                        )
                    }
                }
                for (const k of Object.keys(p.values)) {
                    if (INT_KEY_RE.test(k)) check(Number(k), ['values', k])
                }
                if (p.default !== undefined) check(p.default, ['default'])
            }
        }
    }

    if (bn.enumOffset !== undefined && p.valueType !== 'enum') {
        add(['address', 'bacnet', 'enumOffset'], 'enumOffset применим только к valueType "enum"')
    }
    if (bn.scale !== undefined && p.valueType !== 'numeric') {
        add(['address', 'bacnet', 'scale'], 'scale применим только к valueType "numeric"')
    }
}

// =============================================================================
// ПРОВЕРКИ ПРОФИЛЯ ЦЕЛИКОМ
// =============================================================================

interface Located {
    parameter: ProfileParameter
    section: SectionName
    index: number
}

function locateParameters(profile: Pick<Profile, SectionName>): Located[] {
    const result: Located[] = []
    for (const section of SECTION_NAMES) {
        profile[section].parameters.forEach((parameter, index) => result.push({ parameter, section, index }))
    }
    return result
}

/** Мастер быстрого запуска ссылается на существующие параметры: поля записываются, условия — по числовым читаемым. */
function checkCommissioning(c: Commissioning, byKey: Map<string, Located>, add: Add): void {
    const checkWhen = (when: Record<string, VariantCondition>, path: Path) => {
        for (const key of Object.keys(when)) {
            const source = byKey.get(key)?.parameter
            if (!source) add([...path, key], `Параметр "${key}" не найден`)
            else if (!isReadable(source)) add([...path, key], `Параметр "${key}" не читается`)
            else if (source.valueType !== 'enum' && source.valueType !== 'numeric' && source.valueType !== 'digits') {
                add([...path, key], `Параметр "${key}" должен быть числовым (enum, numeric или digits)`)
            }
        }
    }
    const stepIds = new Set<string>()
    const fieldSteps = new Map<string, string>()
    c.steps.forEach((step, si) => {
        const at: Path = ['commissioning', 'steps', si]
        if (stepIds.has(step.id)) add([...at, 'id'], `Шаг "${step.id}" повторяется`)
        stepIds.add(step.id)
        if (!(COMMISSIONING_STEPS as readonly string[]).includes(step.id) && !step.title) {
            add([...at, 'title'], `Шагу "${step.id}" нужен title: приложение знает названия только шагов ${COMMISSIONING_STEPS.join(', ')}`)
        }
        if (step.when) checkWhen(step.when, [...at, 'when'])
        const keys = new Set<string>()
        step.fields.forEach((field, fi) => {
            const key = getFieldKey(field)
            const path: Path = [...at, 'fields', fi]
            const located = byKey.get(key)
            const p = located?.parameter
            if (!p) return add(path, `Параметр "${key}" не найден`)
            // Регистры управления — команды (пуск, задание): их запись подтверждается отдельно, в мастер они не входят
            if (located.section !== 'configuration') add(path, `Параметр "${key}" не из конфигурации: в мастер входят только настройки`)
            else if (!isWritable(p)) add(path, `Параметр "${key}" не записывается`)
            const prev = fieldSteps.get(key)
            if (prev) add(path, `Параметр "${key}" уже есть в шаге "${prev}"`)
            fieldSteps.set(key, step.id)
            keys.add(key)
            if (typeof field !== 'string') checkWhen(field.when, [...path, 'when'])
        })
        step.presets?.forEach((preset, pi) => {
            for (const key of Object.keys(preset.values)) {
                if (!keys.has(key)) add([...at, 'presets', pi, 'values', key], `Параметр "${key}" не входит в поля шага`)
            }
        })
        step.diagrams?.forEach((d, di) => checkDiagram(d, [...at, 'diagrams', di]))
    })
    for (const [role, key] of Object.entries(c.roles ?? {})) {
        const p = byKey.get(key)?.parameter
        if (!p) add(['commissioning', 'roles', role], `Параметр "${key}" не найден`)
        else if (p.valueType !== 'numeric') add(['commissioning', 'roles', role], `Параметр "${key}" должен быть numeric`)
    }

    // Схема показывает значения: параметры читаются; числа на графиках — numeric, выбор вариантов — по числу
    function readable(key: string, path: Path, numeric: boolean): void {
        const p = byKey.get(key)?.parameter
        if (!p) add(path, `Параметр "${key}" не найден`)
        else if (!isReadable(p)) add(path, `Параметр "${key}" не читается`)
        else if (numeric && p.valueType !== 'numeric') add(path, `Параметр "${key}" должен быть numeric`)
        else if (!numeric && p.valueType !== 'enum' && p.valueType !== 'numeric' && p.valueType !== 'digits') {
            add(path, `Параметр "${key}" должен быть числовым (enum, numeric или digits)`)
        }
    }
    function checkDiagram(d: CommissioningDiagram, at: Path): void {
        if (d.when) checkWhen(d.when, [...at, 'when'])
        const numbers = (keys: Partial<Record<string, string>>) => {
            for (const [slot, key] of Object.entries(keys)) if (key) readable(key, [...at, slot], true)
        }
        switch (d.kind) {
            case 'nameplate':
                if (!Object.keys(c.roles ?? {}).some((r) => r.startsWith('motor.'))) {
                    add(at, 'Шильдику нужны роли motor.* в commissioning.roles')
                }
                break
            case 'autotune':
                readable(d.key, [...at, 'key'], false)
                break
            case 'source':
                readable(d.key, [...at, 'key'], false)
                if (d.wiring) {
                    const w = d.wiring
                    readable(w.key, [...at, 'wiring', 'key'], false)
                    w.inputs?.forEach((t, i) => readable(t.key, [...at, 'wiring', 'inputs', i, 'key'], false))
                    const modes = [w.twoWire, w.threeWire].filter((m) => m !== undefined)
                    const byFunction = modes.some((m) => [m.forward, m.reverse, m.stop].some((r) => r !== undefined && typeof r !== 'string'))
                    if (byFunction && !w.inputs?.length) add([...at, 'wiring', 'inputs'], 'Клеммы по функциям ищутся среди wiring.inputs — список пуст')
                }
                break
            case 'analog':
                numbers({ inputMin: d.inputMin, inputMax: d.inputMax, outputMin: d.outputMin, outputMax: d.outputMax, frequency: d.frequency })
                if (d.range[0] >= d.range[1]) add([...at, 'range'], 'range: нижняя граница должна быть меньше верхней')
                break
            case 'ramp':
                numbers({
                    maxFrequency: d.maxFrequency,
                    highSpeed: d.highSpeed,
                    lowSpeed: d.lowSpeed,
                    base: d.base,
                    accel: d.accel,
                    decel: d.decel,
                })
                if (d.stop) readable(d.stop.key, [...at, 'stop', 'key'], false)
                break
            case 'terminals':
                if (!d.inputs?.length && !d.outputs?.length) add(at, 'Клеммнику нужны inputs и/или outputs')
                d.inputs?.forEach((t, i) => readable(t.key, [...at, 'inputs', i, 'key'], false))
                d.outputs?.forEach((t, i) => readable(t.key, [...at, 'outputs', i, 'key'], false))
                break
            case 'control':
                if (!d.mode && !d.load && !d.motor) add(at, 'Схеме режима нужны mode, load и/или motor')
                for (const part of ['mode', 'load', 'motor'] as const) {
                    const key = d[part]?.key
                    if (key) readable(key, [...at, part, 'key'], false)
                }
                break
            case 'protection':
                if (!d.items?.length && !d.reset) add(at, 'Схеме защит нужны items и/или reset')
                d.items?.forEach((item, i) => {
                    const path: Path = [...at, 'items', i]
                    readable(item.key, [...path, 'key'], false)
                    if (item.digit !== undefined && byKey.get(item.key)?.parameter.valueType !== 'digits') {
                        add([...path, 'digit'], `Разряд указан, а параметр "${item.key}" не digits`)
                    }
                    if (item.timeout) readable(item.timeout, [...path, 'timeout'], true)
                    if (item.when) checkWhen(item.when, [...path, 'when'])
                })
                if (d.reset) {
                    const r = d.reset
                    if (!r.count && !r.enable) add([...at, 'reset'], 'Автосбросу нужен count или enable')
                    if (r.count) readable(r.count, [...at, 'reset', 'count'], true)
                    if (r.interval) readable(r.interval, [...at, 'reset', 'interval'], true)
                    if (r.enable) readable(r.enable.key, [...at, 'reset', 'enable', 'key'], false)
                    if (r.limit) readable(r.limit, [...at, 'reset', 'limit'], false)
                }
                break
            case 'link':
                readable(d.address, [...at, 'address'], true)
                for (const slot of ['baudRate', 'format'] as const) {
                    const key = d[slot]
                    if (!key) continue
                    readable(key, [...at, slot], false)
                    const p = byKey.get(key)?.parameter
                    if (p && !p.linkValues) add([...at, slot], `У параметра "${key}" нет linkValues: схема не узнает настройки линии`)
                }
                if (d.timeout) readable(d.timeout, [...at, 'timeout'], true)
                break
        }
    }
}

function checkProfile(profile: Profile, ctx: z.RefinementCtx): void {
    const add = adder(ctx)
    const at = (e: Located, ...rest: Path): Path => [e.section, 'parameters', e.index, ...rest]

    // --- протоколы и семейства ---
    if (new Set(profile.protocols).size !== profile.protocols.length) {
        add(['protocols'], 'Протоколы не должны повторяться')
    }
    const families = getFamilies(profile.protocols)
    const familySet = new Set(families)
    const familyList = families.map((f) => FAMILY_LABELS[f]).join(', ')

    for (const f of PROTOCOL_FAMILIES) {
        const label = FAMILY_LABELS[f]
        if (familySet.has(f) && !profile.defaults[f]) {
            add(['defaults', f], `В protocols есть ${label}, но defaults.${f} отсутствует`)
        }
        if (!familySet.has(f) && profile.defaults[f]) {
            add(['defaults', f], `defaults.${f} указан, но в protocols нет ${label}`)
        }
        if (!familySet.has(f) && profile.identification[f]) {
            add(['identification', f], `identification.${f} указан, но в protocols нет ${label}`)
        }
    }
    if (profile.protocols.includes('modbus-rtu') && profile.defaults.modbus && !profile.defaults.modbus.rtu) {
        add(['defaults', 'modbus', 'rtu'], 'При modbus-rtu нужны defaults.modbus.rtu')
    }
    if (profile.protocols.includes('bacnet-mstp') && profile.defaults.bacnet && !profile.defaults.bacnet.mstp) {
        add(['defaults', 'bacnet', 'mstp'], 'При bacnet-mstp нужны defaults.bacnet.mstp')
    }

    const all = locateParameters(profile)

    // --- уникальность key на весь профиль ---
    const byKey = new Map<string, Located>()
    for (const e of all) {
        const prev = byKey.get(e.parameter.key)
        if (prev) add(at(e, 'key'), `key "${e.parameter.key}" уже используется в ${prev.section}`)
        else byKey.set(e.parameter.key, e)
    }

    // --- адреса и семейства, monitoring только чтение ---
    for (const e of all) {
        const addrFamilies = getAddressFamilies(e.parameter.address)
        if (!addrFamilies.some((f) => familySet.has(f))) {
            add(at(e, 'address'), `Нет адреса ни для одного семейства из protocols (${familyList})`)
        }
        for (const f of addrFamilies) {
            if (!familySet.has(f)) add(at(e, 'address', f), `Адрес ${FAMILY_LABELS[f]} указан, но в protocols нет ${FAMILY_LABELS[f]}`)
        }
        if (e.section === 'monitoring' && e.parameter.access !== 'r') {
            add(at(e, 'access'), 'Параметры monitoring только для чтения: access должен быть "r"')
        }
        if (e.section === 'control' && e.parameter.access === 'r') {
            add(at(e, 'access'), 'Параметры control записываются: access должен быть "w" или "rw"')
        }
    }

    // --- Modbus: пересечения адресов внутри каждой области ---
    const ranges: Array<{ e: Located; area: ModbusArea; start: number; end: number }> = []
    for (const e of all) {
        const mb = e.parameter.address.modbus
        if (!mb) continue
        const span = getModbusSpan(mb.area, e.parameter.type)
        if (span !== null) ranges.push({ e, area: mb.area, start: mb.register, end: mb.register + span - 1 })
    }
    ranges.sort((a, b) => a.area.localeCompare(b.area) || a.start - b.start)
    let widest: (typeof ranges)[number] | null = null
    for (const r of ranges) {
        if (widest && widest.area === r.area && r.start <= widest.end) {
            add(
                at(r.e, 'address', 'modbus', 'register'),
                `Пересечение адресов ${r.area}: ${widest.e.parameter.key} занимает ${widest.start}–${widest.end}, ` +
                `${r.e.parameter.key} начинается с ${r.start}`
            )
        }
        if (!widest || widest.area !== r.area || r.end > widest.end) widest = r
    }

    // --- CANopen и BACnet: один адрес — один параметр ---
    const canopenSeen = new Map<string, string>()
    const bacnetSeen = new Map<string, string>()
    for (const e of all) {
        const co = e.parameter.address.canopen
        if (co) {
            const k = `${co.index}:${co.subindex}`
            const prev = canopenSeen.get(k)
            if (prev) add(at(e, 'address', 'canopen'), `Объект ${hex(co.index, 4)}:${co.subindex} уже занят параметром ${prev}`)
            else canopenSeen.set(k, e.parameter.key)
        }
        const bn = e.parameter.address.bacnet
        if (bn) {
            const k = `${bn.objectType}:${bn.instance ?? '-'}:${bn.property}`
            const prev = bacnetSeen.get(k)
            if (prev) add(at(e, 'address', 'bacnet'), `Этот объект и свойство BACnet уже заняты параметром ${prev}`)
            else bacnetSeen.set(k, e.parameter.key)
        }
    }

    // --- варианты: условия ссылаются на читаемые числовые параметры без своих вариантов ---
    for (const e of all) {
        const p = e.parameter
        if (p.valueType !== 'numeric' || !p.variants) continue
        p.variants.forEach((v, i) => {
            for (const key of Object.keys(v.when)) {
                const path = at(e, 'variants', i, 'when', key)
                const source = byKey.get(key)?.parameter
                if (!source) add(path, `Параметр "${key}" не найден`)
                else if (key === p.key) add(path, 'Параметр не может зависеть от самого себя')
                else if (!isReadable(source)) add(path, `Параметр "${key}" не читается`)
                else if (source.valueType !== 'enum' && source.valueType !== 'numeric' && source.valueType !== 'digits') {
                    add(path, `Параметр "${key}" должен быть числовым (enum, numeric или digits)`)
                } else if (source.valueType === 'numeric' && source.variants) {
                    add(path, `У параметра "${key}" свои варианты: зависимость через него не допускается`)
                }
            }
        })
    }

    if (profile.commissioning) checkCommissioning(profile.commissioning, byKey, add)

    // --- status (и status.fault — условие того же вида) ---
    const checkStatusCondition = (path: (string | number)[], st: ProfileStatusCondition) => {
        const target = byKey.get(st.source)
        if (!target) {
            add([...path, 'source'], `${path.join('.')}.source="${st.source}" не найден среди параметров`)
            return
        }
        const p = target.parameter
        if (p.access === 'w') add([...path, 'source'], 'Параметр статуса должен читаться (access "r" или "rw")')
        if (p.valueType !== 'enum' && p.valueType !== 'numeric' && p.valueType !== 'digits') {
            add([...path, 'source'], 'Параметр статуса должен быть числовым (enum, numeric или digits)')
        }
        for (const f of families) {
            if (!p.address[f]) {
                add([...path, 'source'], `У параметра статуса нет адреса ${FAMILY_LABELS[f]}: по этому протоколу статус не определится`)
            }
        }
        if (st.mode === 'bit') {
            if (p.type.kind !== 'int' && p.type.kind !== 'bool') {
                add([...path, 'mode'], `Режим bit требует целочисленный тип, получено ${describeType(p.type)}`)
            } else {
                const width = getTypeBitWidth(p.type)
                st.data.forEach((bit, i) => {
                    if (bit < 0 || bit >= width) add([...path, 'data', i], `Бит ${bit} вне диапазона 0…${width - 1} для ${describeType(p.type)}`)
                })
            }
            if (p.address.bacnet && getBacnetValueClass(p.address.bacnet.objectType) === 'analog') {
                add([...path, 'mode'], 'Режим bit неприменим к analog-объекту BACnet')
            }
        }
    }
    if (profile.status) {
        checkStatusCondition(['status'], profile.status)
        const fault = profile.status.fault
        if (fault) {
            checkStatusCondition(['status', 'fault'], fault)
            const code = fault.code ? byKey.get(fault.code)?.parameter : undefined
            if (fault.code && !code) add(['status', 'fault', 'code'], `status.fault.code="${fault.code}" не найден среди параметров`)
            else if (code?.access === 'w') add(['status', 'fault', 'code'], 'Параметр кода аварии должен читаться (access "r" или "rw")')
        }
    }

    // --- connectionRole ---
    const roles = new Map<ConnectionRole, string>()
    for (const e of all) {
        const role = e.parameter.connectionRole
        if (!role) continue
        const f = getConnectionRoleFamily(role)
        if (!familySet.has(f)) add(at(e, 'connectionRole'), `Роль ${role} относится к ${FAMILY_LABELS[f]}, которого нет в protocols`)
        else if (!e.parameter.address[f]) add(at(e, 'connectionRole'), `Роль ${role} требует адреса ${FAMILY_LABELS[f]}`)
        if (e.parameter.access === 'r') add(at(e, 'connectionRole'), 'Параметр с connectionRole должен быть записываемым')
        const prev = roles.get(role)
        if (prev) add(at(e, 'connectionRole'), `Роль ${role} уже назначена параметру ${prev}`)
        else roles.set(role, e.parameter.key)
    }
}

// =============================================================================
// ПРЕДУПРЕЖДЕНИЯ (не мешают загрузке)
// =============================================================================

export function collectProfileWarnings(profile: Profile): SchemaIssue[] {
    const warnings: SchemaIssue[] = []
    const all = locateParameters(profile)
    const at = (e: Located, ...rest: string[]) =>
        [`${e.section}.parameters[${e.parameter.key}]`, ...rest].join('.')

    // 1. multiState: неописанные состояния между 1 и максимумом
    for (const e of all) {
        const p = e.parameter
        const bn = p.address.bacnet
        if (!bn || p.valueType !== 'enum' || getBacnetValueClass(bn.objectType) !== 'multiState') continue
        const offset = bn.enumOffset ?? 0
        const keys = Object.keys(p.values).filter((k) => INT_KEY_RE.test(k)).map(Number)
        if (keys.length === 0) continue
        const max = Math.max(...keys)
        const missing: number[] = []
        for (let v = 1 - offset; v <= max; v++) {
            if (!keys.includes(v)) missing.push(v)
        }
        if (missing.length > 0) {
            const shown = missing.slice(0, 10).join(', ') + (missing.length > 10 ? ', …' : '')
            warnings.push({
                path: at(e, 'values'),
                message: `Состояния ${shown} не описаны: на BACnet они доступны, но без расшифровки`,
            })
        }
    }

    // 2. CANopen: подындекс 0 у составного объекта
    const subindexesByIndex = new Map<number, Set<number>>()
    for (const e of all) {
        const co = e.parameter.address.canopen
        if (!co) continue
        const set = subindexesByIndex.get(co.index) ?? new Set<number>()
        set.add(co.subindex)
        subindexesByIndex.set(co.index, set)
    }
    for (const e of all) {
        const co = e.parameter.address.canopen
        if (!co || co.subindex !== 0) continue
        if ((subindexesByIndex.get(co.index)?.size ?? 0) > 1) {
            warnings.push({
                path: at(e, 'address', 'canopen'),
                message: `${hex(co.index, 4)}:00 у составного объекта: по CiA 301 подындекс 0 хранит число подындексов`,
            })
        }
    }

    // 3. Modbus: запись значений из нескольких регистров частями — если устройство не поддерживает 0x10
    if (!profile.defaults.modbus?.writeMultipleRegisters) {
        for (const e of all) {
            const p = e.parameter
            const mb = p.address.modbus
            if (!mb || mb.area !== 'holding' || p.access === 'r') continue
            const span = getModbusSpan(mb.area, p.type)
            if (span !== null && span > 1) {
                warnings.push({
                    path: at(e, 'address', 'modbus'),
                    message: `Значение занимает ${span} регистра и пишется по одному (0x06): устройство может применить промежуточное значение. Если оно поддерживает 0x10, укажите defaults.modbus.writeMultipleRegisters`,
                })
            }
        }
    }

    return warnings
}

// =============================================================================
// РАЗБОР ДОКУМЕНТА
// =============================================================================

export type ProfileParseResult =
    | { ok: true; profile: Profile; warnings: SchemaIssue[] }
    | { ok: false; reason: 'unsupported-version'; version: string | null; issues: SchemaIssue[] }
    | { ok: false; reason: 'schema'; issues: SchemaIssue[] }

/** Проверяет версию до разбора: на чужой формат одна понятная ошибка вместо десятков. */
export function parseProfileDocument(input: unknown): ProfileParseResult {
    const version = readStringField(input, 'schemaVersion')
    if (version !== PROFILE_SCHEMA_VERSION) {
        return {
            ok: false,
            reason: 'unsupported-version',
            version,
            issues: [
                {
                    path: 'schemaVersion',
                    message: version
                        ? `Формат профиля ${version} не поддерживается, ожидается ${PROFILE_SCHEMA_VERSION}`
                        : 'Не указан schemaVersion',
                },
            ],
        }
    }
    const result = ProfileSchema.safeParse(input)
    if (!result.success) {
        return { ok: false, reason: 'schema', issues: formatZodIssues(result.error, input) }
    }
    return { ok: true, profile: result.data, warnings: collectProfileWarnings(result.data) }
}

// =============================================================================
// КЛЮЧ ПРОФИЛЯ
// =============================================================================

export function makeProfileKey(code: string, version: string): string {
    return `${code}@${version}`
}

export function getProfileKey(profile: Pick<Profile, 'code' | 'version'>): string {
    return makeProfileKey(profile.code, profile.version)
}

export function parseProfileKey(key: string): { code: string; version: string } | null {
    const at = key.lastIndexOf('@')
    if (at <= 0 || at === key.length - 1) return null
    const code = key.slice(0, at)
    const version = key.slice(at + 1)
    if (!CODE_REGEX.test(code) || !/^\d+\.\d+\.\d+$/.test(version)) return null
    return { code, version }
}

// =============================================================================
// ДОСТУП К ПАРАМЕТРАМ
// =============================================================================

export interface ParameterEntry {
    parameter: ProfileParameter
    section: SectionName
}

export function getAllParameters(profile: Profile): ProfileParameter[] {
    return SECTION_NAMES.flatMap((s) => profile[s].parameters)
}

/** Индекс key → параметр и секция. Строить один раз на профиль. */
export function buildParameterIndex(profile: Profile): Map<string, ParameterEntry> {
    const index = new Map<string, ParameterEntry>()
    for (const section of SECTION_NAMES) {
        for (const parameter of profile[section].parameters) index.set(parameter.key, { parameter, section })
    }
    return index
}

export function hasFamilyAddress(p: ProfileParameter, family: ProtocolFamily): boolean {
    return p.address[family] !== undefined
}

export function profileSupportsFamily(profile: Profile, family: ProtocolFamily): boolean {
    return getFamilies(profile.protocols).includes(family)
}

export function isReadable(p: ProfileParameter): boolean {
    return p.access !== 'w'
}

export function isWritable(p: ProfileParameter): boolean {
    return p.access !== 'r'
}

/** Адрес, скорость, сеть: перезапись из шаблона или с другого устройства оборвала бы связь. */
export function isConnectionParameter(p: ProfileParameter): boolean {
    return p.connectionRole !== undefined || p.connection === true || p.linkValues !== undefined
}

export function getParameterDefault(p: ProfileParameter): ParameterValue | undefined {
    return p.valueType === 'bytes' ? undefined : p.default
}

export function getEnumLabel(p: EnumParameter, value: number): Localized | undefined {
    const key = String(value)
    return hasOwn(p.values, key) ? p.values[key] : undefined
}

/** Проверка значения digits: каждый описанный разряд — из values, неописанные — 0. */
export function findInvalidDigit(
    p: Pick<DigitsParameter, 'digits'> & { radix?: number },
    value: number
): { position: number; digit: number } | null {
    const radix = p.radix ?? 10
    const declared = new Map(p.digits.map((d) => [d.position, d]))
    const length = Math.trunc(Math.abs(value)).toString(radix).length
    const maxPos = Math.max(length - 1, ...p.digits.map((d) => d.position))
    for (let pos = 0; pos <= maxPos; pos++) {
        const digit = Math.floor(value / radix ** pos) % radix
        const spec = declared.get(pos)
        if (spec ? !hasOwn(spec.values, String(digit)) : digit !== 0) return { position: pos, digit }
    }
    return null
}

/** Масштаб параметра (Modbus, CANopen). Не numeric — 1. */
export function getParameterScale(p: ProfileParameter): number {
    return p.valueType === 'numeric' ? p.scale ?? 1 : 1
}

/** Масштаб на проводе для семейства: BACnet — address.bacnet.scale ?? 1. */
export function getWireScale(p: ProfileParameter, family: ProtocolFamily): number {
    if (p.valueType !== 'numeric') return 1
    if (!isRawValueFamily(family)) return p.address.bacnet?.scale ?? 1
    return p.scale ?? 1
}

/** Сдвиг перечисления на проводе: только BACnet multiState. */
export function getEnumOffset(p: ProfileParameter, family: ProtocolFamily): number {
    return family === 'bacnet' && p.valueType === 'enum' ? p.address.bacnet?.enumOffset ?? 0 : 0
}

export function getProfileByteOrder(profile: Profile): ByteOrder {
    return profile.defaults.modbus?.byteOrder ?? { ...DEFAULT_BYTE_ORDER }
}