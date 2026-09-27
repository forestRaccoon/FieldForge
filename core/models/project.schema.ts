import { z } from 'zod'
import {
    UuidSchema,
    IsoDateSchema,
    LocalizedSchema,
    ByteOrderSchema,
    AddressSchema,
    RtuAddressSchema,
    TcpAddressSchema,
    isRtuAddress,
    isTcpAddress,
    SLAVE_ID_MIN,
    SLAVE_ID_MAX,
    MODBUS_TCP_DEFAULT_PORT,
    MODBUS_TCP_MIN_PORT,
    MODBUS_TCP_MAX_PORT,
} from './common.schema'

// =============================================================================
// КОНСТАНТЫ
// =============================================================================

/** Версия схемы проекта, которую поддерживает эта реализация. */
export const PROJECT_FORMAT_VERSION = '1.0'

/** Допустимые значения NODE_ENV для окружения. */
export const ENVIRONMENT_TYPES = ['rtu', 'tcp'] as const
export type EnvironmentType = (typeof ENVIRONMENT_TYPES)[number]

/** Методы обнаружения устройства. */
export const DISCOVERY_METHODS = [
    'deviceId',    // идентификация через FC 0x2B
    'fingerprint', // идентификация по отпечатку регистров
    'scan',        // найдено сканированием, но не опознано
    'manual',      // добавлено пользователем вручную
] as const
export type DiscoveryMethod = (typeof DISCOVERY_METHODS)[number]

/** Статус идентификации устройства. */
export const DEVICE_STATUSES = ['identified', 'unknown'] as const
export type DeviceStatus = (typeof DEVICE_STATUSES)[number]

// =============================================================================
// META
// =============================================================================

const LastScanSchema = z.object({
    timestamp: IsoDateSchema,
    foundCount: z.number().int().nonnegative(),
    identifiedCount: z.number().int().nonnegative(),
})

const ProjectMetaSchema = z.object({
    name: z.string().min(1),
    description: z.string().optional(),
    createdAt: IsoDateSchema,
    modifiedAt: IsoDateSchema,
    projectId: UuidSchema,
    lastScan: LastScanSchema.optional(),
})
export type ProjectMeta = z.infer<typeof ProjectMetaSchema>

// =============================================================================
// ОКРУЖЕНИЕ
// =============================================================================

/**
 * Отпечаток COM-порта. Помогает найти порт заново, если он сменил имя.
 */
const PortFingerprintSchema = z.object({
    serialNumber: z.string().optional(),
    vendorId: z.string().optional(),
    productId: z.string().optional(),
})

const RtuEnvironmentSchema = z.object({
    port: z.string().min(1),
    portFingerprint: PortFingerprintSchema.optional(),
    baudRate: z.number().int().positive(),
    dataBits: z.union([z.literal(7), z.literal(8)]),
    parity: z.enum(['none', 'even', 'odd']),
    stopBits: z.union([z.literal(1), z.literal(2)]),
    timeout: z.number().int().positive(),
    retries: z.number().int().nonnegative(),
    interFrameDelay: z.number().int().nonnegative().optional().default(0),
})

/**
 * Отпечаток сетевого интерфейса. Помогает найти адаптер заново, если IP сменился.
 */
const InterfaceFingerprintSchema = z.object({
    macAddress: z.string().optional(),
})

const TcpEnvironmentSchema = z.object({
    network: z.string().min(1),        // CIDR, например "192.168.1.0/24"
    interfaceName: z.string().min(1),
    interfaceFingerprint: InterfaceFingerprintSchema.optional(),
    port: z
        .number()
        .int()
        .min(MODBUS_TCP_MIN_PORT)
        .max(MODBUS_TCP_MAX_PORT)
        .default(MODBUS_TCP_DEFAULT_PORT),
    unitId: z.number().int().min(SLAVE_ID_MIN).max(SLAVE_ID_MAX).default(1),
    timeout: z.number().int().positive(),
    concurrency: z.number().int().positive(),
})

/**
 * Окружение проекта — либо RTU, либо TCP. Дискриминируется по `type`.
 * Строгая проверка через `strict()`: нельзя иметь поля обоих типов.
 */
export const ProjectEnvironmentSchema = z.discriminatedUnion('type', [
    z.object({
        type: z.literal('rtu'),
        rtu: RtuEnvironmentSchema,
    }).strict(),
    z.object({
        type: z.literal('tcp'),
        tcp: TcpEnvironmentSchema,
    }).strict(),
])
export type ProjectEnvironment = z.infer<typeof ProjectEnvironmentSchema>

// =============================================================================
// DISCOVERY
// =============================================================================

const DeviceDiscoverySchema = z.object({
    method: z.enum(DISCOVERY_METHODS),
    identifiedAt: IsoDateSchema,
})
export type DeviceDiscovery = z.infer<typeof DeviceDiscoverySchema>

// =============================================================================
// УСТРОЙСТВО
// =============================================================================

/**
 * Значения параметров. Ключ — `key` параметра из профиля.
 * Значение — человекочитаемое число (после применения scale).
 *
 * Отсутствие ключа означает «не читалось, показываем дефолт из профиля».
 */
const ValuesSchema = z.record(z.string(), z.number())
export type ProjectDeviceValues = z.infer<typeof ValuesSchema>

/**
 * Схема устройства проекта.
 *
 * Различается по `status`:
 *   - identified: есть profileRef (строка) и byteOrder (объект)
 *   - unknown:    profileRef = null и byteOrder = null
 */
const BaseDeviceSchema = z.object({
    id: UuidSchema,
    name: z.string().min(1),
    enabled: z.boolean(),
    address: AddressSchema,
    status: z.enum(DEVICE_STATUSES),
    discovery: DeviceDiscoverySchema,
    lastSeenAt: IsoDateSchema,
    values: ValuesSchema,
    notes: z.string(),
})

const IdentifiedDeviceSchema = BaseDeviceSchema.extend({
    status: z.literal('identified'),
    profileRef: z.string().min(1),
    byteOrder: ByteOrderSchema,
})

const UnknownDeviceSchema = BaseDeviceSchema.extend({
    status: z.literal('unknown'),
    profileRef: z.null(),
    byteOrder: z.null(),
})

export const ProjectDeviceSchema = z.discriminatedUnion('status', [
    IdentifiedDeviceSchema,
    UnknownDeviceSchema,
])
export type ProjectDevice = z.infer<typeof ProjectDeviceSchema>

// =============================================================================
// ПРОЕКТ
// =============================================================================

/**
 * Схема проекта.
 *
 * Проверки на уровне всего проекта:
 * - environment.type совпадает с типом адреса каждого устройства
 * - уникальность device.id
 * - уникальность device.address
 * - каждый device.profileRef присутствует в profiles[]
 */
export const ProjectSchema = z
    .object({
        formatVersion: z.literal(PROJECT_FORMAT_VERSION),
        meta: ProjectMetaSchema,
        environment: ProjectEnvironmentSchema,
        profiles: z.array(z.string().min(1)),
        devices: z.array(ProjectDeviceSchema),
    })
    .superRefine((project, ctx) => {
        const envType = project.environment.type

        // 1. Соответствие типа адреса устройства типу окружения
        for (const device of project.devices) {
            const addrIsRtu = isRtuAddress(device.address)
            const addrIsTcp = isTcpAddress(device.address)

            if (envType === 'rtu' && !addrIsRtu) {
                ctx.addIssue({
                    code: 'custom',
                    message: `Устройство "${device.name}" имеет TCP-адрес, но окружение RTU`,
                    path: ['devices'],
                })
            }
            if (envType === 'tcp' && !addrIsTcp) {
                ctx.addIssue({
                    code: 'custom',
                    message: `Устройство "${device.name}" имеет RTU-адрес, но окружение TCP`,
                    path: ['devices'],
                })
            }
        }

        // 2. Уникальность device.id
        const ids = project.devices.map((d) => d.id)
        if (ids.length !== new Set(ids).size) {
            ctx.addIssue({
                code: 'custom',
                message: 'id устройств должны быть уникальны',
                path: ['devices'],
            })
        }

        // 3. Уникальность device.address
        const addressKeys = project.devices.map((d) => {
            if (isRtuAddress(d.address)) return `rtu:${d.address.slaveId}`
            return `tcp:${d.address.ip}:${d.address.unitId}`
        })
        if (addressKeys.length !== new Set(addressKeys).size) {
            ctx.addIssue({
                code: 'custom',
                message: 'Адреса устройств должны быть уникальны',
                path: ['devices'],
            })
        }

        // 4. Все profileRef присутствуют в profiles[]
        const profileSet = new Set(project.profiles)
        for (const device of project.devices) {
            if (device.status === 'identified' && !profileSet.has(device.profileRef)) {
                ctx.addIssue({
                    code: 'custom',
                    message: `Устройство "${device.name}" ссылается на профиль ${device.profileRef}, которого нет в profiles[]`,
                    path: ['devices'],
                })
            }
        }

        // 5. profiles[] содержит только уникальные ключи
        if (project.profiles.length !== new Set(project.profiles).size) {
            ctx.addIssue({
                code: 'custom',
                message: 'Ключи профилей в profiles[] должны быть уникальны',
                path: ['profiles'],
            })
        }
    })

export type Project = z.infer<typeof ProjectSchema>

// =============================================================================
// ХЕЛПЕРЫ
// =============================================================================

/**
 * Формирует формат адреса для отображения в UI.
 * RTU: "1"
 * TCP: "192.168.1.10"
 */
export function formatDeviceAddress(device: ProjectDevice): string {
    if (isRtuAddress(device.address)) return String(device.address.slaveId)
    return device.address.ip
}

/**
 * Возвращает список ключей профилей, реально использованных устройствами.
 * Может отличаться от `profiles[]`, если какие-то профили больше не используются.
 */
export function getUsedProfileKeys(project: Project): string[] {
    const keys = new Set<string>()
    for (const device of project.devices) {
        if (device.status === 'identified') {
            keys.add(device.profileRef)
        }
    }
    return Array.from(keys)
}

/**
 * Синхронизирует `profiles[]` с реально используемыми профилями в устройствах.
 * Возвращает новый массив ключей.
 */
export function syncProfileRefs(project: Project): string[] {
    return getUsedProfileKeys(project)
}