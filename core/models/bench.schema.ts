import { z } from 'zod'
import { ByteOrderSchema, PortSchema, UuidSchema } from './common.schema'
import { BACNET_MAX_INSTANCE, MODBUS_AREAS, MODBUS_MAX_ADDRESS, MODBUS_MAX_READ_BITS, MODBUS_MAX_READ_REGISTERS, isBitArea } from './address.schema'
import { BacnetIpAddressSchema, type BacnetIpAddress } from './device-address'
import type { ErrorPayload } from './errors'
import { IpLinkSchema, SerialLinkSchema } from './link.schema'
import type { ParameterValue } from './profile.schema'

// =============================================================================
// СТЕНД СВЯЗИ: подключения и опросы без проекта (data/bench.json)
// =============================================================================

/** projectId стенда в portClaims: порт держит не проект, а стенд. */
export const BENCH_OWNER_ID = 'bench'
/** Опросов (у сервера — таблиц) в одном подключении. */
export const BENCH_MAX_POLLS = 32
/** Устройств-имитаторов на одном сервере. */
export const BENCH_MAX_DEVICES = 16
/** Точек опроса в подключении BACnet. */
export const BENCH_MAX_POINTS = 64
/** Объектов из object-list за один просмотр устройства (читаются по одному). */
export const BENCH_MAX_OBJECTS = 1000

/** Командуемые объекты BACnet (AO, AV, BO, BV, MSO, MSV): запись с приоритетом и её снятие. */
export const BACNET_COMMANDABLE_TYPES: readonly number[] = [1, 2, 4, 5, 14, 19]

export const BACNET_OBJECT_NAMES: Record<number, string> = {
    0: 'AI',
    1: 'AO',
    2: 'AV',
    3: 'BI',
    4: 'BO',
    5: 'BV',
    6: 'calendar',
    8: 'device',
    10: 'file',
    12: 'loop',
    13: 'MSI',
    14: 'MSO',
    15: 'notification-class',
    17: 'schedule',
    19: 'MSV',
    20: 'trend-log',
    23: 'accumulator',
    45: 'integer-value',
    46: 'large-analog-value',
    48: 'positive-integer-value',
}

/** Типы объектов имитатора BACnet: AI, AO, AV, BI, BO, BV, MSI, MSO, MSV. */
export const BACNET_SIM_TYPES: readonly number[] = [0, 1, 2, 3, 4, 5, 13, 14, 19]
/** Объектов в устройстве-таблице сервера BACnet. */
export const BENCH_MAX_SIM_OBJECTS = 256

/** «AV 5»; тип без короткого имени — номером. */
export const bacnetObjectLabel = (objectType: number, instance: number) => `${BACNET_OBJECT_NAMES[objectType] ?? `type ${objectType}`} ${instance}`

/** Как показывать регистры опроса. hex и bin — одно слово как есть. */
export const BENCH_FORMATS = ['u16', 's16', 'hex', 'bin', 'u32', 's32', 'f32', 'f64'] as const
export type BenchFormat = (typeof BENCH_FORMATS)[number]

/** Регистров на одно значение формата. */
export const BENCH_FORMAT_WORDS: Record<BenchFormat, 1 | 2 | 4> = {
    u16: 1,
    s16: 1,
    hex: 1,
    bin: 1,
    u32: 2,
    s32: 2,
    f32: 2,
    f64: 4,
}

export const BenchPollSchema = z
    .object({
        id: UuidSchema,
        unit: z.number().int().min(0).max(255),
        area: z.enum(MODBUS_AREAS),
        start: z.number().int().min(0).max(MODBUS_MAX_ADDRESS),
        count: z.number().int().min(1).max(MODBUS_MAX_READ_BITS),
        intervalMs: z.number().int().min(100).max(3_600_000).default(1000),
        format: z.enum(BENCH_FORMATS).default('u16'),
        byteOrder: ByteOrderSchema.default({ swapBytes: false, swapWords: false }),
        /** Запись одного регистра функцией 16 — для устройств без функции 06. */
        writeMultiple: z.boolean().default(false),
        enabled: z.boolean().default(true),
    })
    .strict()
    .superRefine((p, ctx) => {
        const max = isBitArea(p.area) ? MODBUS_MAX_READ_BITS : MODBUS_MAX_READ_REGISTERS
        if (p.count > max) ctx.addIssue({ code: 'custom', path: ['count'], message: `Не больше ${max} за запрос` })
        if (p.start + p.count - 1 > MODBUS_MAX_ADDRESS) {
            ctx.addIssue({ code: 'custom', path: ['count'], message: 'Диапазон выходит за адрес 65535' })
        }
    })
export type BenchPoll = z.infer<typeof BenchPollSchema>

export const BenchLinkSchema = z.discriminatedUnion('kind', [
    z
        .object({
            kind: z.literal('modbus-rtu'),
            serial: SerialLinkSchema,
            /** Пауза между кадрами сверх 3,5 символа, мс. */
            interFrameDelay: z.number().int().min(0).max(1000).default(0),
        })
        .strict(),
    z
        .object({
            kind: z.literal('modbus-tcp'),
            host: z
                .string()
                .trim()
                .min(1, 'Не указан адрес')
                .max(253)
                .regex(/^[A-Za-z0-9.-]+$/, 'Адрес: IP или имя хоста'),
            port: PortSchema.default(502),
        })
        .strict(),
])
export type BenchLink = z.infer<typeof BenchLinkSchema>

const NameSchema = z.string().trim().max(60).default('')

/** Клиент: опрашивает устройства на линии или по сети. */
export const BenchClientSessionSchema = z
    .object({
        id: UuidSchema,
        role: z.literal('client'),
        name: NameSchema,
        link: BenchLinkSchema,
        timeoutMs: z.number().int().min(50).max(60_000).default(1000),
        retries: z.number().int().min(0).max(5).default(0),
        polls: z.array(BenchPollSchema).max(BENCH_MAX_POLLS).default([]),
    })
    .strict()
export type BenchClientSession = z.infer<typeof BenchClientSessionSchema>

export const BenchServerLinkSchema = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('modbus-rtu'), serial: SerialLinkSchema }).strict(),
    z
        .object({
            kind: z.literal('modbus-tcp'),
            port: PortSchema.default(502),
            /** all — отвечает устройствам в сети; local — только программам на этом компьютере. */
            listen: z.enum(['all', 'local']).default('all'),
        })
        .strict(),
])
export type BenchServerLink = z.infer<typeof BenchServerLinkSchema>

/** Имитатор устройства на сервере: модель по профилю на своём адресе. */
export const BenchSimDeviceSchema = z
    .object({
        id: UuidSchema,
        unit: z.number().int().min(1).max(247),
        /** Ключ профиля: код@версия. */
        profile: z.string().min(1).max(200),
        running: z.boolean().default(false),
        fault: z.boolean().default(false),
    })
    .strict()
export type BenchSimDevice = z.infer<typeof BenchSimDeviceSchema>

/** Сервер: отвечает на запросы других устройств. Таблицы (polls) — открытые регистры, devices — имитаторы по профилю. */
export const BenchServerSessionSchema = z
    .object({
        id: UuidSchema,
        role: z.literal('server'),
        name: NameSchema,
        link: BenchServerLinkSchema,
        polls: z.array(BenchPollSchema).max(BENCH_MAX_POLLS).default([]),
        devices: z
            .array(BenchSimDeviceSchema)
            .max(BENCH_MAX_DEVICES)
            .default([])
            .superRefine((list, ctx) => {
                const seen = new Set<number>()
                list.forEach((d, i) => {
                    if (seen.has(d.unit)) ctx.addIssue({ code: 'custom', path: [i, 'unit'], message: `Адрес ${d.unit} уже занят` })
                    seen.add(d.unit)
                })
            }),
    })
    .strict()
export type BenchServerSession = z.infer<typeof BenchServerSessionSchema>

/** Точка опроса BACnet: presentValue и statusFlags объекта устройства. */
export const BenchBacnetPointSchema = z
    .object({
        id: UuidSchema,
        device: BacnetIpAddressSchema,
        /** Код типа объекта BACnet (0 — analog-input, 19 — multi-state-value…) и его номер. */
        objectType: z.number().int().min(0).max(1023),
        instance: z.number().int().min(0).max(BACNET_MAX_INSTANCE),
        /** objectName при добавлении — подпись, пока нет связи. */
        name: z.string().max(200).default(''),
        enabled: z.boolean().default(true),
    })
    .strict()
export type BenchBacnetPoint = z.infer<typeof BenchBacnetPointSchema>

/** Клиент BACnet/IP: поиск устройств (Who-Is), их объекты и опрос выбранных точек. */
export const BenchBacnetSessionSchema = z
    .object({
        id: UuidSchema,
        role: z.literal('bacnet-client'),
        name: NameSchema,
        link: z
            .object({
                kind: z.literal('bacnet-ip'),
                /** Сетевой интерфейс и подсеть: Who-Is уходит на её широковещательный адрес. */
                ip: IpLinkSchema,
                /** UDP-порт BACnet: устройств и широковещательных запросов. */
                port: PortSchema.default(47808),
            })
            .strict(),
        timeoutMs: z.number().int().min(100).max(60_000).default(3000),
        retries: z.number().int().min(0).max(5).default(1),
        /** Период опроса всех точек, мс. */
        intervalMs: z.number().int().min(200).max(3_600_000).default(1000),
        /** Приоритет записи в командуемые объекты: 1 — высший, 16 — низший. */
        writePriority: z.number().int().min(1).max(16).default(16),
        points: z.array(BenchBacnetPointSchema).max(BENCH_MAX_POINTS).default([]),
    })
    .strict()
export type BenchBacnetSession = z.infer<typeof BenchBacnetSessionSchema>

/** Объект устройства-таблицы сервера BACnet; значение живёт в работающем сервере, как регистры таблиц Modbus. */
export const BenchBacnetSimObjectSchema = z
    .object({
        objectType: z
            .number()
            .int()
            .refine((t) => BACNET_SIM_TYPES.includes(t), 'Тип объекта не поддерживается'),
        instance: z.number().int().min(0).max(BACNET_MAX_INSTANCE),
        name: z.string().trim().min(1).max(64),
    })
    .strict()
export type BenchBacnetSimObject = z.infer<typeof BenchBacnetSimObjectSchema>

/** Устройство сервера BACnet: по профилю (объекты, объект device, «Работа» и «Авария» — из него) или своя таблица objects. */
export const BenchBacnetSimDeviceSchema = z
    .object({
        id: UuidSchema,
        instance: z.number().int().min(0).max(BACNET_MAX_INSTANCE),
        name: z.string().trim().min(1).max(64),
        /** Ключ профиля код@версия; null — своя таблица. */
        profile: z.string().min(1).max(200).nullable().default(null),
        running: z.boolean().default(false),
        /** У всех объектов — флаг fault в statusFlags; у профиля — ещё и авария по его описанию статуса. */
        fault: z.boolean().default(false),
        objects: z
            .array(BenchBacnetSimObjectSchema)
            .max(BENCH_MAX_SIM_OBJECTS)
            .default([])
            .superRefine((list, ctx) => {
                const seen = new Set<string>()
                list.forEach((o, i) => {
                    const key = `${o.objectType}:${o.instance}`
                    if (seen.has(key)) ctx.addIssue({ code: 'custom', path: [i, 'instance'], message: `Объект ${bacnetObjectLabel(o.objectType, o.instance)} уже есть` })
                    seen.add(key)
                })
            }),
    })
    .strict()
export type BenchBacnetSimDevice = z.infer<typeof BenchBacnetSimDeviceSchema>

/** Сервер BACnet/IP: устройства-имитаторы на UDP-порту; больше одного — отвечают из сети network за маршрутизатором стенда. */
export const BenchBacnetServerSessionSchema = z
    .object({
        id: UuidSchema,
        role: z.literal('bacnet-server'),
        name: NameSchema,
        link: z.object({ kind: z.literal('bacnet-ip'), port: PortSchema.default(47808) }).strict(),
        network: z.number().int().min(1).max(65534).default(1000),
        devices: z
            .array(BenchBacnetSimDeviceSchema)
            .max(BENCH_MAX_DEVICES)
            .default([])
            .superRefine((list, ctx) => {
                const seen = new Set<number>()
                list.forEach((d, i) => {
                    if (seen.has(d.instance)) ctx.addIssue({ code: 'custom', path: [i, 'instance'], message: `Номер устройства ${d.instance} уже занят` })
                    seen.add(d.instance)
                })
            }),
    })
    .strict()
export type BenchBacnetServerSession = z.infer<typeof BenchBacnetServerSessionSchema>

export const BenchSessionSchema = z.discriminatedUnion('role', [
    BenchClientSessionSchema,
    BenchServerSessionSchema,
    BenchBacnetSessionSchema,
    BenchBacnetServerSessionSchema,
])
export type BenchSession = z.infer<typeof BenchSessionSchema>

export const BenchFileSchema = z.object({ sessions: z.array(BenchSessionSchema).max(32) }).strict()

// =============================================================================
// СОСТОЯНИЕ (сервер → окно)
// =============================================================================

export interface BenchPollState {
    /** Последние прочитанные регистры или биты (0/1); при ошибке остаются прежние. */
    values: number[] | null
    /** Время последнего ответа или ошибки, мс Unix. */
    at: number | null
    error: ErrorPayload | null
    /** Запросов и ошибок с подключения (или сброса). */
    tx: number
    err: number
    /** Время последнего ответа, мс. */
    ms: number | null
}

/** Тип значения BACnet на проводе: тем же типом кодируется запись. other — не показывается (дата, битовая строка…). */
export type BenchValueType = 'real' | 'double' | 'unsigned' | 'signed' | 'enumerated' | 'boolean' | 'string' | 'null' | 'other'

export interface BenchPointState {
    /** presentValue; null — NULL или тип other. При ошибке остаётся прежнее. */
    value: number | string | boolean | null
    type: BenchValueType | null
    /** statusFlags битами: 1 — in-alarm, 2 — fault, 4 — overridden, 8 — out-of-service; null — не прочитаны. */
    flags: number | null
    /** units объекта (код BACnetEngineeringUnits), читаются один раз; null — у объекта нет. */
    units?: number | null
    at: number | null
    error: ErrorPayload | null
    tx: number
    err: number
    ms: number | null
}

/** Устройство, ответившее на Who-Is; name, vendor, model — свойства объекта device (null — не прочитаны). */
export interface BenchBacnetDevice {
    address: BacnetIpAddress
    vendorId: number
    name: string | null
    vendor: string | null
    model: string | null
}

/** Объект из object-list устройства. */
export interface BenchBacnetObject {
    objectType: number
    instance: number
    name: string | null
}

/** Объект имитатора BACnet: presentValue, приоритет, с которого оно взято (null — relinquishDefault или не командуемый). */
export interface BenchBacnetSimObjectState {
    objectType: number
    instance: number
    name: string
    value: number
    units: number | null
    priority: number | null
}

/** Устройство сервера BACnet в состоянии: модель профиля (null — своя таблица или профиль не найден) и объекты. */
export interface BenchBacnetSimState {
    model: string | null
    /** У профиля есть описание статуса — переключатель «Работа» что-то меняет. */
    hasStatus: boolean
    objects: BenchBacnetSimObjectState[]
}

/** Строка журнала обмена: кадры (hex), ошибки и события сервера (info: клиент подключился и т. п.). */
export interface BenchTraffic {
    id: number
    at: number
    dir: 'tx' | 'rx' | 'err' | 'info'
    text: string
}

export interface BenchSessionState {
    status: 'stopped' | 'connecting' | 'connected' | 'error'
    error: string | null
    /** Проект, забравший COM-порт у стенда, — до следующего подключения. */
    takenBy: string | null
    polls: Record<string, BenchPollState>
    /** Сервер: TCP-клиентов на связи, запросов к нему и ответов-исключений. */
    server?: { clients: number; requests: number; exceptions: number }
    /** Имитаторы: параметры из профиля по id устройства (каноническое значение; null — не декодируется). */
    devices?: Record<string, Record<string, ParameterValue | null>>
    /** BACnet: точки по id и устройства последнего поиска. */
    points?: Record<string, BenchPointState>
    discovered?: BenchBacnetDevice[]
    /** Сервер BACnet: устройства по id. */
    bacnetDevices?: Record<string, BenchBacnetSimState>
}

/** Событие потока /api/bench/events: настройки, состояние и новые строки журнала по подключениям. */
export interface BenchSnapshot {
    sessions: BenchSession[]
    states: Record<string, BenchSessionState>
    traffic: Record<string, BenchTraffic[]>
}
