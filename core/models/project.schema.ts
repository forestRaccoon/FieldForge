import { z } from 'zod'
import { UuidSchema, IsoDateSchema, ByteOrderSchema, DEFAULT_BYTE_ORDER, type ByteOrder } from './common.schema'
import { PROTOCOL_INFO, getProtocolFamily, type ProtocolFamily } from './protocol'
import { BACNET_MSTP_BAUD_RATES, parseProfileKey, getProfileByteOrder, type Profile } from './profile.schema'
import { EnvironmentSchema, type ProjectEnvironment } from './environment.schema'
import { DeviceAddressSchema, formatDeviceAddress, getDeviceAddressKeys, parseDeviceAddress } from './device-address'
import { formatZodIssues, readStringField, type SchemaIssue } from './issues'

export const PROJECT_FORMAT_VERSION = '2.0'

export const DISCOVERY_METHODS = [
    'identity', // FC 0x2B / объект 0x1018 / Device
    'fingerprint',
    'scan',
    'manual',
] as const
export type DiscoveryMethod = (typeof DISCOVERY_METHODS)[number]

export const ParameterValueSchema = z.union([z.number().finite(), z.string()])

// =============================================================================
// УСТРОЙСТВО
// =============================================================================

/** Переопределения настроек профиля — по семействам протоколов. */
export const DeviceOverridesSchema = z
    .object({
        modbus: z.object({ byteOrder: ByteOrderSchema.optional() }).strict().optional(),
    })
    .strict()
export type DeviceOverrides = z.infer<typeof DeviceOverridesSchema>

export const ProjectDeviceSchema = z
    .object({
        id: UuidSchema,
        name: z.string().trim().min(1, 'Имя устройства не может быть пустым').max(100),
        enabled: z.boolean().default(true),
        environmentId: UuidSchema,
        /** Форма адреса зависит от вида окружения — проверяется на уровне проекта. */
        address: DeviceAddressSchema,
        profileRef: z
            .string()
            .refine((k) => parseProfileKey(k) !== null, 'Ожидается ключ профиля вида vendor.model@1.0.0')
            .nullable(),
        overrides: DeviceOverridesSchema.optional(),
        discovery: z.object({ method: z.enum(DISCOVERY_METHODS), at: IsoDateSchema }).strict(),
        lastSeenAt: IsoDateSchema.optional(),
        /** Только configuration и только отличающиеся от default. */
        values: z.record(z.string(), ParameterValueSchema).default({}),
        notes: z.string().max(10_000).default(''),
    })
    .strict()

export type ProjectDevice = z.infer<typeof ProjectDeviceSchema>
export type ProjectDeviceInput = z.input<typeof ProjectDeviceSchema>

// =============================================================================
// META И ПРОЕКТ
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

const ProjectObjectSchema = z
    .object({
        formatVersion: z.literal(PROJECT_FORMAT_VERSION),
        meta: ProjectMetaSchema,
        environments: z.array(EnvironmentSchema).length(1, 'В этой версии поддерживается ровно одно окружение'),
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
        if (env.kind === 'bacnet-mstp' && !(BACNET_MSTP_BAUD_RATES as readonly number[]).includes(env.link.baudRate)) {
            add(['environments', i, 'link', 'baudRate'], `Скорости MS/TP: ${BACNET_MSTP_BAUD_RATES.join(', ')}`)
        }
    })
    const envById = new Map(project.environments.map((e) => [e.id, e]))

    const deviceIds = new Set<string>()
    const owners = new Map<string, string>()
    project.devices.forEach((device, i) => {
        if (deviceIds.has(device.id)) add(['devices', i, 'id'], `id устройства "${device.id}" повторяется`)
        deviceIds.add(device.id)

        const env = envById.get(device.environmentId)
        if (!env) {
            add(['devices', i, 'environmentId'], `Окружение ${device.environmentId} не найдено`)
            return
        }
        if (!parseDeviceAddress(env.kind, device.address)) {
            add(['devices', i, 'address'], `Адрес устройства "${device.name}" не подходит для ${PROTOCOL_INFO[env.kind].label}`)
            return
        }
        for (const key of getDeviceAddressKeys(device.address, env)) {
            const owner = owners.get(`${env.id}|${key}`)
            if (owner) {
                add(['devices', i, 'address'], `Адрес ${formatDeviceAddress(device.address, env)} уже занят устройством "${owner}"`)
                return
            }
        }
        for (const key of getDeviceAddressKeys(device.address, env)) owners.set(`${env.id}|${key}`, device.name)
    })
})

export type Project = z.infer<typeof ProjectSchema>
export type ProjectInput = z.input<typeof ProjectSchema>

// =============================================================================
// ХЕЛПЕРЫ
// =============================================================================

export function getEnvironmentFamily(env: ProjectEnvironment): ProtocolFamily {
    return getProtocolFamily(env.kind)
}

export function getEnvironment(project: Project, id: string): ProjectEnvironment | null {
    return project.environments.find((e) => e.id === id) ?? null
}

/** В этой версии окружение ровно одно. */
export function getPrimaryEnvironment(project: Project): ProjectEnvironment {
    return project.environments[0]
}

export function isDeviceIdentified(device: ProjectDevice): device is ProjectDevice & { profileRef: string } {
    return device.profileRef !== null
}

export function getUsedProfileKeys(project: Project): string[] {
    const keys = new Set<string>()
    for (const d of project.devices) if (d.profileRef) keys.add(d.profileRef)
    return Array.from(keys)
}

export function profileSupportsEnvironment(profile: Profile, env: ProjectEnvironment): boolean {
    return profile.protocols.includes(env.kind)
}

/** Modbus: overrides устройства → defaults профиля → ABCD. */
export function getDeviceByteOrder(device: Pick<ProjectDevice, 'overrides'>, profile: Profile | null): ByteOrder {
    return device.overrides?.modbus?.byteOrder ?? (profile ? getProfileByteOrder(profile) : { ...DEFAULT_BYTE_ORDER })
}

export function isByteOrderOverridden(device: Pick<ProjectDevice, 'overrides'>): boolean {
    return device.overrides?.modbus?.byteOrder !== undefined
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
    if (!result.success) return { ok: false, reason: 'schema', issues: formatZodIssues(result.error, input) }
    return { ok: true, project: result.data }
}