import { z } from 'zod'
import {
    ByteOrderSchema,
    DeviceAddressSchema,
    DISCOVERY_METHODS,
    ParameterValueSchema,
    PROTOCOLS,
    UuidSchema,
    SECTION_NAMES,
    type ConnectionRole,
    type ErrorPayload,
    type ParameterValue,
    type Profile,
    type Project,
    type SectionName,
} from '@core/models'
import type { DriverStatus, IdentificationResult, LinkStatsSnapshot, ScanFound, ScanProgress } from '@core/protocols'
import type { DetectAttempt, DetectResult } from '@core/protocols/modbus/detect'

// =============================================================================
// СОСТОЯНИЕ
// =============================================================================

export type LinkState = 'unknown' | 'online' | 'offline'
export type RunState = 'unknown' | 'running' | 'stopped'
/** none — не назначен; missing — нет в каталоге; unsupported — не поддерживает протокол окружения. */
export type ProfileState = 'none' | 'ok' | 'missing' | 'unsupported'

/** Предлагаемое изменение настроек канала: { baudRate: 38400 }, { bitrate: 500000 }. */
export type LinkPatch = Record<string, number | string>

export interface DeviceLiveState {
    link: LinkState
    run: RunState
    /** Выполнено условие аварии профиля (status.fault); без связи — false. */
    fault: boolean
    /** Идёт запись пачкой: сколько параметров уже отправлено. */
    writing: { done: number; total: number } | null
    /** Итог последней записи — отметка на карточке схемы. */
    lastWrite: { ok: number; failed: number; at: string } | null
    /** У профиля есть status — может быть «работает». */
    hasStatus: boolean
    profileState: ProfileState
    lastError: ErrorPayload | null
    lastSeenAt: string | null
}

export interface LiveValue {
    value: ParameterValue
    at: string
}

/** Вкладка таблицы параметров: разделы профиля и избранное. */
export const PARAMETER_VIEWS = ['configuration', 'monitoring', 'control', 'favorites'] as const
export type ParameterView = (typeof PARAMETER_VIEWS)[number]

/** Авто-обновление: опрашиваются только параметры, видимые на экране (keys). */
export interface WatchTarget {
    deviceId: string
    /** Вкладка, где оно включено (для индикатора). */
    section: ParameterView
    keys: string[]
}

/** Открытый на сервере проект: рельс и главная показывают все открытые сразу. */
export interface OpenProjectSummary {
    projectId: string
    name: string
    dirty: boolean
    /** Сколько окон (вкладок) показывают проект; 0 — проект в фоне, связь через 10 с отключается. */
    windows: number
    lines: { total: number; connected: number; busy: number }
    devices: { total: number; online: number; offline: number }
    /** За устройства отвечают имитаторы. */
    simulation: boolean
}

/** Проект имитируется: written — настройки, записанные в имитаторы (на настоящих устройствах их нет). */
export interface SimulationState {
    written: Record<string, Record<string, ParameterValue>>
}

/** Другой открытый проект, который держит порт линии. */
export interface PortHolder {
    projectId: string
    projectName: string
}

export interface ConnectionInfo extends DriverStatus {
    /** Пользователь включил связь (Link). */
    enabled: boolean
    /** Идёт сканирование линии. */
    scanning: boolean
    /** Драйвер протокола реализован. */
    available: boolean
    /** Линия включена, но порт держит другой проект: подключится, когда он освободится. */
    busy?: PortHolder | null
    /** Порт забрал другой проект — линия отключена. */
    takenBy?: PortHolder | null
}

/** Записан параметр шины — UI предлагает обновить настройки окружения. */
export interface PendingLinkPatch {
    environmentId: string
    patch: LinkPatch
    /** Устройства линии, в которые уже записаны эти параметры шины. */
    deviceIds: string[]
    /** Устройство не ответило на запись: скорее всего, уже перешло на новые настройки. */
    unconfirmed?: boolean
}

/**
 * Те же параметры шины записаны в ещё одно устройство той же линии — оно добавляется к списку
 * переведённых; другие параметры или другая линия — отсчёт начинается заново.
 */
export function mergePendingLinkPatch(
    prev: PendingLinkPatch | null,
    environmentId: string,
    patch: LinkPatch,
    deviceId: string,
    unconfirmed = false
): PendingLinkPatch {
    const same = prev !== null && prev.environmentId === environmentId && JSON.stringify(prev.patch) === JSON.stringify(patch)
    const deviceIds = same ? [...new Set([...prev.deviceIds, deviceId])] : [deviceId]
    return { environmentId, patch, deviceIds, ...(unconfirmed || (same && prev.unconfirmed) ? { unconfirmed: true } : {}) }
}

export interface RuntimeSnapshot {
    project: Project
    fileName: string
    dirty: boolean
    profiles: Record<string, Profile>
    missingProfiles: string[]
    /** Связь по каждому окружению (порту ПК). */
    connections: Record<string, ConnectionInfo>
    devices: Record<string, DeviceLiveState>
    values: Record<string, Record<string, LiveValue>>
    watch: WatchTarget | null
    pendingLinkPatch: PendingLinkPatch | null
    /** null — программа работает с оборудованием. */
    simulation: SimulationState | null
    history: HistoryInfo
    /** Счётчики обмена: линия → устройство (только с кем уже был обмен). */
    diagnostics: Record<string, Record<string, LinkStatsSnapshot>>
    /**
     * Номер последнего разосланного события. Снимок из ответа на запрос может прийти
     * позже событий потока — клиент отбрасывает снимок старше уже полученных событий.
     */
    seq: number
}

/** Событие в потоке: с порядковым номером. */
export type SequencedEvent = RuntimeEvent & { seq?: number }

/** Сколько шагов можно отменить и вернуть (Ctrl+Z / Ctrl+Shift+Z). */
export interface HistoryInfo {
    undo: number
    redo: number
}

export type RuntimeEvent =
    | { type: 'snapshot'; snapshot: RuntimeSnapshot }
    | { type: 'project'; project: Project; fileName: string; dirty: boolean }
    | { type: 'profiles'; profiles: Record<string, Profile>; missingProfiles: string[] }
    | { type: 'connection'; environmentId: string; connection: ConnectionInfo }
    | { type: 'device'; deviceId: string; state: DeviceLiveState }
    | {
    type: 'values'
    deviceId: string
    values: Record<string, LiveValue>
    errors: Record<string, ErrorPayload>
    /** Значения устройства сброшены (сменился профиль, адрес, порядок байт). */
    reset?: boolean
}
    | { type: 'watch'; watch: WatchTarget | null }
    | { type: 'pendingLinkPatch'; pending: PendingLinkPatch | null }
    | { type: 'simulation'; simulation: SimulationState | null }
    | { type: 'history'; history: HistoryInfo }
    | { type: 'autosaved'; fileName: string }
    /** Счётчики обмена устройств линии — раз в 2 с, если был обмен, и сразу после сброса. */
    | { type: 'diagnostics'; environmentId: string; devices: Record<string, LinkStatsSnapshot> }
    | { type: 'closed' }

// =============================================================================
// РЕЗУЛЬТАТЫ ОПЕРАЦИЙ
// =============================================================================

export interface ReadResponse {
    values: Record<string, LiveValue>
    errors: Record<string, ErrorPayload>
}

export interface WriteKeyResult {
    ok: boolean
    error?: ErrorPayload
    /** Перечитанное значение (кроме access "w"). */
    value?: ParameterValue
    verifyError?: ErrorPayload
}

export interface ConnectionChange {
    role: ConnectionRole
    value: number
    /** address — меняется адрес устройства; link — настройки шины. */
    target: 'address' | 'link'
    /** address: адрес в проекте обновлён. link: всегда false — ждёт подтверждения. */
    applied: boolean
}

export interface WriteResponse {
    results: Record<string, WriteKeyResult>
    connectionChanges: ConnectionChange[]
}

export interface IdentifyResponse {
    identification: IdentificationResult
    /** Ключ назначенного профиля; null — нечего назначать или кандидатов несколько. */
    assigned: string | null
}

export interface ScanResultItem extends ScanFound {
    /** Устройство с таким адресом уже есть в проекте. */
    existingDeviceId: string | null
}

/** События потока сканирования. */
export type ScanStreamEvent =
    | { type: 'progress'; progress: ScanProgress }
    | { type: 'found'; item: ScanResultItem }
    | { type: 'done'; items: ScanResultItem[]; cancelled: boolean }
    | { type: 'error'; error: ErrorPayload }

/** Автоопределение скорости и формата RS-485: каждая попытка, итог (null — никто не ответил). */
export type DetectStreamEvent =
    | { type: 'attempt'; attempt: DetectAttempt }
    | { type: 'done'; result: DetectResult | null; cancelled: boolean }
    | { type: 'error'; error: ErrorPayload }

// =============================================================================
// ВХОДНЫЕ ДАННЫЕ КОМАНД
// =============================================================================

const PositionSchema = z.object({ x: z.number().finite(), y: z.number().finite() }).strict()

export const AddDeviceRequestSchema = z
    .object({
        address: DeviceAddressSchema.nullable().default(null),
        profileRef: z.string().nullable().default(null),
        name: z.string().trim().min(1).max(100).optional(),
        method: z.enum(DISCOVERY_METHODS).default('manual'),
        /** Для устройства без профиля — обязательны (по ним работает опознание). */
        protocols: z.array(z.enum(PROTOCOLS)).min(1).optional(),
        /** Желаемое место на схеме; занято — ближайшее свободное. Не задано — «этажами» под ПК. */
        position: PositionSchema.optional(),
        /** Подключить в конец цепочки этой линии (найденные сканированием). */
        environmentId: UuidSchema.optional(),
    })
    .strict()
export type AddDeviceRequest = z.input<typeof AddDeviceRequestSchema>

export const DevicePatchSchema = z
    .object({
        name: z.string().trim().min(1).max(100).optional(),
        enabled: z.boolean().optional(),
        address: DeviceAddressSchema.optional(),
        notes: z.string().max(10_000).optional(),
        position: PositionSchema.optional(),
        favorites: z.array(z.string().min(1).max(64)).max(500).optional(),
    })
    .strict()
export type DevicePatch = z.infer<typeof DevicePatchSchema>

/** Новый провод; addresses — адреса устройств, которые этим проводом попадают на линию. */
export const WireRequestSchema = z
    .object({
        kind: z.enum(PROTOCOLS),
        a: UuidSchema,
        b: UuidSchema,
        addresses: z.record(UuidSchema, DeviceAddressSchema).default({}),
    })
    .strict()
export type WireRequest = z.input<typeof WireRequestSchema>

/** Положение ПК и/или комментарии схемы целиком. */
export const CanvasPatchSchema = z
    .object({
        host: PositionSchema.optional(),
        notes: z
            .array(z.object({ id: UuidSchema, text: z.string().max(2000), position: PositionSchema }).strict())
            .max(500)
            .optional(),
        /** Новые координаты нескольких узлов разом (перемещение группы): id устройства, комментария или "host". */
        positions: z.record(z.string().min(1).max(64), PositionSchema).optional(),
    })
    .strict()
export type CanvasPatch = z.infer<typeof CanvasPatchSchema>

/** Вставка скопированного: ref — временные ключи, провода только между вставляемыми устройствами. */
export const PasteRequestSchema = z
    .object({
        devices: z
            .array(
                z
                    .object({
                        ref: z.string().min(1).max(64),
                        name: z.string().trim().min(1).max(100),
                        profileRef: z.string().nullable(),
                        protocols: z.array(z.enum(PROTOCOLS)).min(1),
                        values: z.record(z.string(), z.union([z.number().finite(), z.string()])).default({}),
                        overrides: z.unknown().optional(),
                        notes: z.string().max(10_000).default(''),
                        favorites: z.array(z.string().min(1).max(64)).max(500).default([]),
                        position: PositionSchema,
                    })
                    .strict()
            )
            .max(200)
            .default([]),
        wires: z
            .array(z.object({ kind: z.enum(PROTOCOLS), a: z.string(), b: z.string() }).strict())
            .max(400)
            .default([]),
        notes: z
            .array(z.object({ text: z.string().max(2000), position: PositionSchema }).strict())
            .max(200)
            .default([]),
    })
    .strict()
export type PasteRequest = z.input<typeof PasteRequestSchema>

export const RemoveNodesSchema = z
    .object({
        deviceIds: z.array(UuidSchema).max(500).default([]),
        noteIds: z.array(UuidSchema).max(500).default([]),
    })
    .strict()
export type RemoveNodesRequest = z.input<typeof RemoveNodesSchema>

export const MetaPatchSchema = z
    .object({
        name: z.string().trim().min(1).max(200).optional(),
        description: z.string().max(10_000).optional(),
        autosave: z.boolean().optional(),
        driftCheck: z.boolean().optional(),
    })
    .strict()
export type MetaPatch = z.infer<typeof MetaPatchSchema>

export const ByteOrderRequestSchema = ByteOrderSchema.nullable()

/** Имитатор устройства: состояние по статусу профиля или значение параметра, который с оборудования только читается. */
export const SimulateRequestSchema = z.union([
    z.object({ running: z.boolean(), fault: z.boolean() }).strict(),
    z.object({ key: z.string().min(1).max(64), value: ParameterValueSchema }).strict(),
])
export type SimulateRequest = z.infer<typeof SimulateRequestSchema>

export const ReadRequestSchema = z
    .object({
        section: z.enum(SECTION_NAMES).optional(),
        keys: z.array(z.string().min(1)).max(2000).optional(),
        /** Фоновое чтение (сверка при подключении): уступает действиям пользователя, опросу и сканированию. */
        background: z.boolean().optional(),
    })
    .strict()
    .refine((r) => (r.section === undefined) !== (r.keys === undefined), {
        message: 'Укажите section или keys',
    })
export type ReadRequest = z.infer<typeof ReadRequestSchema>