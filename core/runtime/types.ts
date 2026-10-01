import { z } from 'zod'
import {
    ByteOrderSchema,
    CidrSchema,
    DeviceAddressSchema,
    DISCOVERY_METHODS,
    SECTION_NAMES,
    SlaveIdSchema,
    type ConnectionRole,
    type ErrorPayload,
    type ParameterValue,
    type Profile,
    type Project,
    type SectionName,
} from '@core/models'
import type { DriverStatus } from '@core/protocols'
import type { IdentificationResult } from '@core/identification'
import type { ScanFound } from '@core/scanner'

// =============================================================================
// СОСТОЯНИЕ
// =============================================================================

export type LinkState = 'unknown' | 'online' | 'offline'
export type RunState = 'unknown' | 'running' | 'stopped'
/** none — не назначен; missing — нет в каталоге; unsupported — не поддерживает протокол окружения. */
export type ProfileState = 'none' | 'ok' | 'missing' | 'unsupported'

export interface DeviceLiveState {
    link: LinkState
    run: RunState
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

export interface WatchTarget {
    deviceId: string
    section: SectionName
}

export interface ConnectionInfo extends DriverStatus {
    /** Пользователь включил связь (Link). */
    enabled: boolean
}

export interface RuntimeSnapshot {
    project: Project
    fileName: string
    dirty: boolean
    profiles: Record<string, Profile>
    missingProfiles: string[]
    connection: ConnectionInfo
    devices: Record<string, DeviceLiveState>
    values: Record<string, Record<string, LiveValue>>
    watch: WatchTarget | null
    scanning: boolean
}

export type RuntimeEvent =
    | { type: 'snapshot'; snapshot: RuntimeSnapshot }
    | { type: 'project'; project: Project; fileName: string; dirty: boolean }
    | { type: 'profiles'; profiles: Record<string, Profile>; missingProfiles: string[] }
    | { type: 'connection'; connection: ConnectionInfo }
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
    | { type: 'scan'; scanning: boolean }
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
    /** Перечитать не удалось. */
    verifyError?: ErrorPayload
}

export interface ConnectionChange {
    role: ConnectionRole
    value: ParameterValue
    /** Адрес устройства в проекте обновлён автоматически. */
    applied: boolean
}

export interface WriteResponse {
    results: Record<string, WriteKeyResult>
    connectionChanges: ConnectionChange[]
}

export interface IdentifyResponse {
    identification: IdentificationResult
    /** Ключ назначенного профиля; null — назначать нечего или кандидатов несколько. */
    assigned: string | null
}

export interface ScanResultItem extends ScanFound {
    /** Устройство с таким адресом уже есть в проекте. */
    existingDeviceId: string | null
}

// =============================================================================
// ВХОДНЫЕ ДАННЫЕ КОМАНД (проверяются и в API, и здесь)
// =============================================================================

export const ScanRequestSchema = z
    .object({
        range: z.tuple([SlaveIdSchema, SlaveIdSchema]).optional(),
        network: CidrSchema.optional(),
        unitId: z.number().int().min(0).max(255).optional(),
        timeout: z.number().int().min(20).max(10_000).optional(),
        retries: z.number().int().min(0).max(3).optional(),
        concurrency: z.number().int().min(1).max(100).optional(),
    })
    .strict()
    .refine((r) => !r.range || r.range[0] <= r.range[1], { message: 'Начало диапазона больше конца', path: ['range'] })

export const AddDeviceRequestSchema = z
    .object({
        address: DeviceAddressSchema,
        profileRef: z.string().nullable().default(null),
        name: z.string().trim().min(1).max(100).optional(),
        method: z.enum(DISCOVERY_METHODS).default('manual'),
    })
    .strict()
export type AddDeviceRequest = z.input<typeof AddDeviceRequestSchema>

export const DevicePatchSchema = z
    .object({
        name: z.string().trim().min(1).max(100).optional(),
        enabled: z.boolean().optional(),
        address: DeviceAddressSchema.optional(),
        notes: z.string().max(10_000).optional(),
    })
    .strict()
export type DevicePatch = z.infer<typeof DevicePatchSchema>

export const MetaPatchSchema = z
    .object({
        name: z.string().trim().min(1).max(200).optional(),
        description: z.string().max(10_000).optional(),
    })
    .strict()
export type MetaPatch = z.infer<typeof MetaPatchSchema>

export const ByteOrderRequestSchema = ByteOrderSchema.nullable()

export const ReadRequestSchema = z
    .object({
        section: z.enum(SECTION_NAMES).optional(),
        keys: z.array(z.string().min(1)).max(2000).optional(),
    })
    .strict()
    .refine((r) => (r.section === undefined) !== (r.keys === undefined), {
        message: 'Укажите section или keys',
    })
export type ReadRequest = z.infer<typeof ReadRequestSchema>