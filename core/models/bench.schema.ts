import { z } from 'zod'
import { ByteOrderSchema, PortSchema, UuidSchema } from './common.schema'
import { MODBUS_AREAS, MODBUS_MAX_ADDRESS, MODBUS_MAX_READ_BITS, MODBUS_MAX_READ_REGISTERS, isBitArea } from './address.schema'
import type { ErrorPayload } from './errors'
import { SerialLinkSchema } from './link.schema'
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

export const BenchSessionSchema = z.discriminatedUnion('role', [BenchClientSessionSchema, BenchServerSessionSchema])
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
}

/** Событие потока /api/bench/events: настройки, состояние и новые строки журнала по подключениям. */
export interface BenchSnapshot {
    sessions: BenchSession[]
    states: Record<string, BenchSessionState>
    traffic: Record<string, BenchTraffic[]>
}
