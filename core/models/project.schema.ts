import { z } from 'zod'
import {
    UuidSchema,
    IsoDateSchema,
    ByteOrderSchema,
    SerialFormatSchema,
    SlaveIdSchema,
    PortSchema,
    DEFAULT_BYTE_ORDER,
    type ByteOrder,
} from './common.schema'
import { getProtocolFamily, type Protocol, type ProtocolFamily } from './protocol'
import { MODBUS_MAX_READ_REGISTERS } from './address.schema'
import { parseProfileKey, getProfileByteOrder, type Profile } from './profile.schema'
import { CidrSchema, Ipv4Schema } from './net'
import { formatZodIssues, readStringField, type SchemaIssue } from './issues'

// =============================================================================
// КОНСТАНТЫ
// =============================================================================

export const PROJECT_FORMAT_VERSION = '2.0'

/** Виды окружений, поддерживаемые в фазе 0. */
export const ENVIRONMENT_KINDS = ['modbus-rtu', 'modbus-tcp'] as const satisfies readonly Protocol[]
export type EnvironmentKind = (typeof ENVIRONMENT_KINDS)[number]

export const DISCOVERY_METHODS = [
    'identity', // FC 0x2B / объект 0x1018 / Device
    'fingerprint', // по отпечатку регистров
    'scan', // найдено, но не опознано
    'manual', // добавлено вручную
] as const
export type DiscoveryMethod = (typeof DISCOVERY_METHODS)[number]

export const ParameterValueSchema = z.union([z.number().finite(), z.string()])

// =============================================================================
// НАСТРОЙКИ ПРОТОКОЛА
// =============================================================================

const IntervalSchema = z.number().int().min(200).max(60_000)

const ModbusProtocolBase = {
    /** Ожидание ответа, мс. */
    timeout: z.number().int().min(50).max(60_000).default(1000),
    retries: z.number().int().min(0).max(10).default(2),
    /** Предел окружения; фактический = min(окружение, профиль). */
    maxReadRegisters: z.number().int().min(1).max(MODBUS_MAX_READ_REGISTERS).default(10),
    /** Период фонового опроса статуса, мс. */
    statusIntervalMs: IntervalSchema.default(1000),
    /** Период авто-обновления вкладки, мс. */
    watchIntervalMs: IntervalSchema.default(500),
}

const RtuProtocolSchema = z
    .object({
        ...ModbusProtocolBase,
        /** Дополнительная пауза между кадрами сверх 3.5 символа, мс. */
        interFrameDelay: z.number().int().min(0).max(1000).default(0),
    })
    .strict()

const TcpProtocolSchema = z
    .object({
        ...ModbusProtocolBase,
        retries: z.number().int().min(0).max(10).default(1),
        maxReadRegisters: z.number().int().min(1).max(MODBUS_MAX_READ_REGISTERS).default(100),
        /** Таймаут установления TCP-соединения, мс. */
        connectTimeout: z.number().int().min(100).max(60_000).default(3000),
    })
    .strict()

// =============================================================================
// НАСТРОЙКИ СКАНИРОВАНИЯ
// =============================================================================

const RtuScanSchema = z
    .object({
        timeout: z.number().int().min(20).max(10_000).default(500),
        retries: z.number().int().min(0).max(3).default(0),
        range: z.tuple([SlaveIdSchema, SlaveIdSchema]).default([1, 247]),
    })
    .strict()
    .refine((s) => s.range[0] <= s.range[1], { message: 'Начало диапазона больше конца', path: ['range'] })

const TcpScanSchema = z
    .object({
        timeout: z.number().int().min(50).max(10_000).default(1500),
        concurrency: z.number().int().min(1).max(100).default(10),
        /** unitId, на который отправляется проверка. */
        unitId: z.number().int().min(0).max(255).default(1),
    })
    .strict()

// =============================================================================
// ФИЗИЧЕСКИЙ УРОВЕНЬ
// =============================================================================

const RtuLinkSchema = SerialFormatSchema.extend({
    port: z.string().min(1, 'Не выбран порт'),
    /** Помогает найти адаптер, если сменилось имя порта. */
    portFingerprint: z
        .object({
            serialNumber: z.string().optional(),
            vendorId: z.string().optional(),
            productId: z.string().optional(),
        })
        .strict()
        .optional(),
})

const TcpLinkSchema = z
    .object({
        interfaceName: z.string().min(1, 'Не выбран сетевой интерфейс'),
        interfaceFingerprint: z.object({ macAddress: z.string().optional() }).strict().optional(),
        /** Подсеть для сканирования. */
        network: CidrSchema,
        /** Порт Modbus TCP по умолчанию для устройств окружения. */
        port: PortSchema.default(502),
    })
    .strict()

// =============================================================================
// ОКРУЖЕНИЕ
// =============================================================================

const EnvironmentBase = {
    id: UuidSchema,
    name: z.string().trim().min(1).max(100).optional(),
}

export const ModbusRtuEnvironmentSchema = z
    .object({
        ...EnvironmentBase,
        kind: z.literal('modbus-rtu'),
        link: RtuLinkSchema,
        protocol: RtuProtocolSchema.default({}),
        scan: RtuScanSchema.default({}),
    })
    .strict()

export const ModbusTcpEnvironmentSchema = z
    .object({
        ...EnvironmentBase,
        kind: z.literal('modbus-tcp'),
        link: TcpLinkSchema,
        protocol: TcpProtocolSchema.default({}),
        scan: TcpScanSchema.default({}),
    })
    .strict()

export const EnvironmentSchema = z.discriminatedUnion('kind', [
    ModbusRtuEnvironmentSchema,
    ModbusTcpEnvironmentSchema,
])

export type ProjectEnvironment = z.infer<typeof EnvironmentSchema>
export type ModbusRtuEnvironment = z.infer<typeof ModbusRtuEnvironmentSchema>
export type ModbusTcpEnvironment = z.infer<typeof ModbusTcpEnvironmentSchema>
export type EnvironmentInput = z.input<typeof EnvironmentSchema>

// =============================================================================
// АДРЕС УСТРОЙСТВА
// =============================================================================

export const RtuDeviceAddressSchema = z.object({ slaveId: SlaveIdSchema }).strict()

export const TcpDeviceAddressSchema = z
    .object({
        host: Ipv4Schema,
        unitId: z.number().int().min(0).max(255),
        /** Если не задан — link.port окружения. */
        port: PortSchema.optional(),
    })
    .strict()

export const DeviceAddressSchema = z.union([RtuDeviceAddressSchema, TcpDeviceAddressSchema])

export type RtuDeviceAddress = z.infer<typeof RtuDeviceAddressSchema>
export type TcpDeviceAddress = z.infer<typeof TcpDeviceAddressSchema>
export type DeviceAddress = z.infer<typeof DeviceAddressSchema>

export function isRtuDeviceAddress(a: DeviceAddress): a is RtuDeviceAddress {
    return 'slaveId' in a
}

export function isTcpDeviceAddress(a: DeviceAddress): a is TcpDeviceAddress {
    return 'host' in a
}

// =============================================================================
// УСТРОЙСТВО
// =============================================================================

export const ProjectDeviceSchema = z
    .object({
        id: UuidSchema,
        name: z.string().trim().min(1, 'Имя устройства не может быть пустым').max(100),
        enabled: z.boolean().default(true),
        environmentId: UuidSchema,
        address: DeviceAddressSchema,
        /** null — профиль не назначен. Состояние «опознано» вычисляется отсюда. */
        profileRef: z
            .string()
            .refine((k) => parseProfileKey(k) !== null, 'Ожидается ключ профиля вида vendor.model@1.0.0')
            .nullable(),
        overrides: z
            .object({
                modbus: z.object({ byteOrder: ByteOrderSchema.optional() }).strict().optional(),
            })
            .strict()
            .optional(),
        discovery: z
            .object({
                method: z.enum(DISCOVERY_METHODS),
                at: IsoDateSchema,
            })
            .strict(),
        lastSeenAt: IsoDateSchema.optional(),
        /** Только configuration и только отличающиеся от default. */
        values: z.record(z.string(), ParameterValueSchema).default({}),
        notes: z.string().max(10_000).default(''),
    })
    .strict()

export type ProjectDevice = z.infer<typeof ProjectDeviceSchema>
export type ProjectDeviceInput = z.input<typeof ProjectDeviceSchema>

// =============================================================================
// META
// =============================================================================

const ProjectMetaSchema = z
    .object({
        projectId: UuidSchema,
        name: z.string().trim().min(1, 'Имя проекта не может быть пустым').max(200),
        description: z.string().max(10_000).optional(),
        createdAt: IsoDateSchema,
        modifiedAt: IsoDateSchema,
        lastScan: z
            .object({
                at: IsoDateSchema,
                foundCount: z.number().int().nonnegative(),
                identifiedCount: z.number().int().nonnegative(),
            })
            .strict()
            .optional(),
    })
    .strict()
export type ProjectMeta = z.infer<typeof ProjectMetaSchema>

// =============================================================================
// ПРОЕКТ
// =============================================================================

const ProjectObjectSchema = z
    .object({
        formatVersion: z.literal(PROJECT_FORMAT_VERSION),
        meta: ProjectMetaSchema,
        environments: z
            .array(EnvironmentSchema)
            .length(1, 'В этой версии поддерживается ровно одно окружение'),
        devices: z.array(ProjectDeviceSchema).default([]),
    })
    .strict()

export const ProjectSchema = ProjectObjectSchema.superRefine((project, ctx) => {
    const add = (path: (string | number)[], message: string) =>
        ctx.addIssue({ code: z.ZodIssueCode.custom, path, message })

    const envIds = new Set<string>()
    project.environments.forEach((env, i) => {
        if (envIds.has(env.id)) add(['environments', i, 'id'], `id окружения "${env.id}" повторяется`)
        envIds.add(env.id)
    })
    const envById = new Map(project.environments.map((e) => [e.id, e]))

    const deviceIds = new Set<string>()
    const addressOwners = new Map<string, string>()
    project.devices.forEach((device, i) => {
        if (deviceIds.has(device.id)) add(['devices', i, 'id'], `id устройства "${device.id}" повторяется`)
        deviceIds.add(device.id)

        const env = envById.get(device.environmentId)
        if (!env) {
            add(['devices', i, 'environmentId'], `Окружение ${device.environmentId} не найдено`)
            return
        }

        if (!isAddressCompatible(env.kind, device.address)) {
            add(['devices', i, 'address'], `Адрес устройства "${device.name}" не подходит для окружения ${env.kind}`)
            return
        }

        const key = `${env.id}|${getDeviceAddressKey(device.address, env)}`
        const owner = addressOwners.get(key)
        if (owner) {
            add(
                ['devices', i, 'address'],
                `Адрес ${formatDeviceAddress(device.address, env)} уже занят устройством "${owner}"`
            )
        } else {
            addressOwners.set(key, device.name)
        }
    })
})

export type Project = z.infer<typeof ProjectSchema>
export type ProjectInput = z.input<typeof ProjectSchema>

// =============================================================================
// АДРЕСА УСТРОЙСТВ
// =============================================================================

export function isAddressCompatible(kind: EnvironmentKind, address: DeviceAddress): boolean {
    switch (kind) {
        case 'modbus-rtu':
            return isRtuDeviceAddress(address)
        case 'modbus-tcp':
            return isTcpDeviceAddress(address)
    }
}

export function getDeviceTcpPort(address: TcpDeviceAddress, env: ProjectEnvironment): number {
    return address.port ?? (env.kind === 'modbus-tcp' ? env.link.port : 502)
}

/** Ключ уникальности адреса в пределах окружения. */
export function getDeviceAddressKey(address: DeviceAddress, env: ProjectEnvironment): string {
    if (isRtuDeviceAddress(address)) return `rtu:${address.slaveId}`
    return `tcp:${address.host}:${getDeviceTcpPort(address, env)}:${address.unitId}`
}

/**
 * RTU: "5"
 * TCP: "192.168.1.10 · 3", порт показывается, если отличается от порта окружения.
 */
export function formatDeviceAddress(address: DeviceAddress, env?: ProjectEnvironment): string {
    if (isRtuDeviceAddress(address)) return String(address.slaveId)
    const envPort = env?.kind === 'modbus-tcp' ? env.link.port : 502
    const port = address.port ?? envPort
    return `${address.host}${port !== envPort ? `:${port}` : ''} · ${address.unitId}`
}

// =============================================================================
// ХЕЛПЕРЫ ПРОЕКТА
// =============================================================================

export function getEnvironmentFamily(env: ProjectEnvironment): ProtocolFamily {
    return getProtocolFamily(env.kind)
}

export function getEnvironment(project: Project, id: string): ProjectEnvironment | null {
    return project.environments.find((e) => e.id === id) ?? null
}

/** В фазе 0 окружение ровно одно. */
export function getPrimaryEnvironment(project: Project): ProjectEnvironment {
    return project.environments[0]
}

export function isDeviceIdentified(
    device: ProjectDevice
): device is ProjectDevice & { profileRef: string } {
    return device.profileRef !== null
}

/** Список используемых профилей вычисляется из устройств, в файле он не хранится. */
export function getUsedProfileKeys(project: Project): string[] {
    const keys = new Set<string>()
    for (const d of project.devices) {
        if (d.profileRef) keys.add(d.profileRef)
    }
    return Array.from(keys)
}

export function profileSupportsEnvironment(profile: Profile, env: ProjectEnvironment): boolean {
    return profile.protocols.includes(env.kind)
}

/** overrides устройства → defaults профиля → ABCD. */
export function getDeviceByteOrder(device: ProjectDevice, profile: Profile | null): ByteOrder {
    return (
        device.overrides?.modbus?.byteOrder ??
        (profile ? getProfileByteOrder(profile) : { ...DEFAULT_BYTE_ORDER })
    )
}

export function isByteOrderOverridden(device: ProjectDevice): boolean {
    return device.overrides?.modbus?.byteOrder !== undefined
}

/** Фактический предел регистров за запрос: минимум из окружения и профиля. */
export function getEffectiveMaxReadRegisters(env: ProjectEnvironment, profile: Profile | null): number {
    const fromProfile = profile?.defaults.modbus?.maxReadRegisters ?? MODBUS_MAX_READ_REGISTERS
    return Math.max(1, Math.min(env.protocol.maxReadRegisters, fromProfile))
}

// =============================================================================
// РАЗБОР ДОКУМЕНТА
// =============================================================================

export type ProjectParseResult =
    | { ok: true; project: Project }
    | { ok: false; reason: 'unsupported-version'; version: string | null; issues: SchemaIssue[] }
    | { ok: false; reason: 'schema'; issues: SchemaIssue[] }

export function parseProjectDocument(input: unknown): ProjectParseResult {
    const version = readStringField(input, 'formatVersion')
    if (version !== PROJECT_FORMAT_VERSION) {
        return {
            ok: false,
            reason: 'unsupported-version',
            version,
            issues: [
                {
                    path: 'formatVersion',
                    message: version
                        ? `Формат проекта ${version} не поддерживается, ожидается ${PROJECT_FORMAT_VERSION}`
                        : 'Не указан formatVersion',
                },
            ],
        }
    }
    const result = ProjectSchema.safeParse(input)
    if (!result.success) {
        return { ok: false, reason: 'schema', issues: formatZodIssues(result.error, input) }
    }
    return { ok: true, project: result.data }
}