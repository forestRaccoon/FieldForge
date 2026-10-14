import { z } from 'zod'
import { SlaveIdSchema, PortSchema } from './common.schema'
import { BACNET_MAX_INSTANCE } from './address.schema'
import { Ipv4Schema } from './net'
import type {
    EnvironmentKind,
    ModbusTcpEnvironment,
    BacnetIpEnvironment,
    EthernetIpEnvironment,
    ProjectEnvironment,
} from './environment.schema'
import type { ConnectionRole } from './profile.schema'

// =============================================================================
// АДРЕСА УСТРОЙСТВ ПО ВИДАМ ОКРУЖЕНИЯ
// =============================================================================

const BacnetInstanceSchema = z.number().int().min(0).max(BACNET_MAX_INSTANCE)

export const ModbusRtuAddressSchema = z.object({ slaveId: SlaveIdSchema }).strict()

export const ModbusTcpAddressSchema = z
    .object({
        host: Ipv4Schema,
        unitId: z.number().int().min(0).max(255),
        /** Если не задан — protocol.port окружения. */
        port: PortSchema.optional(),
    })
    .strict()

export const CanopenNodeAddressSchema = z.object({ nodeId: z.number().int().min(1).max(127) }).strict()

export const BacnetIpAddressSchema = z
    .object({
        host: Ipv4Schema,
        port: PortSchema.optional(),
        deviceInstance: BacnetInstanceSchema,
        /** Устройство за BACnet-маршрутизатором (например, MS/TP за IP-шлюзом). */
        route: z
            .object({
                network: z.number().int().min(1).max(65534),
                /** MAC в удалённой сети, hex: "05" для MS/TP. */
                mac: z.string().regex(/^([0-9a-fA-F]{2}){1,7}$/),
            })
            .strict()
            .optional(),
    })
    .strict()

export const BacnetMstpAddressSchema = z
    .object({
        mac: z.number().int().min(0).max(254),
        deviceInstance: BacnetInstanceSchema,
    })
    .strict()

/** Explicit messaging по TCP; port — если не задан, protocol.port окружения. */
export const EthernetIpAddressSchema = z
    .object({
        host: Ipv4Schema,
        port: PortSchema.optional(),
    })
    .strict()

export const DEVICE_ADDRESS_SCHEMAS = {
    'modbus-rtu': ModbusRtuAddressSchema,
    'modbus-tcp': ModbusTcpAddressSchema,
    canopen: CanopenNodeAddressSchema,
    'bacnet-ip': BacnetIpAddressSchema,
    'bacnet-mstp': BacnetMstpAddressSchema,
    'ethernet-ip': EthernetIpAddressSchema,
} as const satisfies Record<EnvironmentKind, z.ZodTypeAny>

/** Наборы полей не пересекаются, поэтому strict-объекты различаются однозначно. */
export const DeviceAddressSchema = z.union([
    ModbusRtuAddressSchema,
    ModbusTcpAddressSchema,
    CanopenNodeAddressSchema,
    BacnetIpAddressSchema,
    BacnetMstpAddressSchema,
    EthernetIpAddressSchema,
])

export type ModbusRtuAddress = z.infer<typeof ModbusRtuAddressSchema>
export type ModbusTcpAddress = z.infer<typeof ModbusTcpAddressSchema>
export type CanopenNodeAddress = z.infer<typeof CanopenNodeAddressSchema>
export type BacnetIpAddress = z.infer<typeof BacnetIpAddressSchema>
export type BacnetMstpAddress = z.infer<typeof BacnetMstpAddressSchema>
export type EthernetIpAddress = z.infer<typeof EthernetIpAddressSchema>
export type DeviceAddress = z.infer<typeof DeviceAddressSchema>

export type DeviceAddressByKind = {
    'modbus-rtu': ModbusRtuAddress
    'modbus-tcp': ModbusTcpAddress
    canopen: CanopenNodeAddress
    'bacnet-ip': BacnetIpAddress
    'bacnet-mstp': BacnetMstpAddress
    'ethernet-ip': EthernetIpAddress
}

/** null — адрес не подходит для этого вида окружения. */
export function parseDeviceAddress<K extends EnvironmentKind>(kind: K, address: unknown): DeviceAddressByKind[K] | null {
    const result = DEVICE_ADDRESS_SCHEMAS[kind].safeParse(address)
    return result.success ? (result.data as DeviceAddressByKind[K]) : null
}

// =============================================================================
// ПОЛЯ АДРЕСА (для универсального редактора в UI)
// =============================================================================

export interface AddressFieldSpec {
    name: string
    type: 'int' | 'ipv4'
    min?: number
    max?: number
    optional?: boolean
}

export const ADDRESS_FIELDS: Record<EnvironmentKind, AddressFieldSpec[]> = {
    'modbus-rtu': [{ name: 'slaveId', type: 'int', min: 1, max: 247 }],
    'modbus-tcp': [
        { name: 'host', type: 'ipv4' },
        { name: 'unitId', type: 'int', min: 0, max: 255 },
        { name: 'port', type: 'int', min: 1, max: 65535, optional: true },
    ],
    canopen: [{ name: 'nodeId', type: 'int', min: 1, max: 127 }],
    'bacnet-ip': [
        { name: 'host', type: 'ipv4' },
        { name: 'deviceInstance', type: 'int', min: 0, max: BACNET_MAX_INSTANCE },
        { name: 'port', type: 'int', min: 1, max: 65535, optional: true },
    ],
    'bacnet-mstp': [
        { name: 'mac', type: 'int', min: 0, max: 254 },
        { name: 'deviceInstance', type: 'int', min: 0, max: BACNET_MAX_INSTANCE },
    ],
    'ethernet-ip': [
        { name: 'host', type: 'ipv4' },
        { name: 'port', type: 'int', min: 1, max: 65535, optional: true },
    ],
}

// =============================================================================
// КЛЮЧИ И ФОРМАТИРОВАНИЕ (адрес уже проверен parseDeviceAddress)
// =============================================================================

export function getDeviceTcpPort(address: ModbusTcpAddress, env: ModbusTcpEnvironment): number {
    return address.port ?? env.protocol.port
}

export function getEthernetIpDevicePort(address: EthernetIpAddress, env: EthernetIpEnvironment): number {
    return address.port ?? env.protocol.port
}

export function getBacnetDevicePort(address: BacnetIpAddress, env: BacnetIpEnvironment): number {
    return address.port ?? env.protocol.port
}

/** Ключи уникальности в пределах окружения. Первый — основной. */
export function getDeviceAddressKeys(address: DeviceAddress, env: ProjectEnvironment): string[] {
    switch (env.kind) {
        case 'modbus-rtu':
            return [`slave:${(address as ModbusRtuAddress).slaveId}`]
        case 'modbus-tcp': {
            const a = address as ModbusTcpAddress
            return [`tcp:${a.host}:${getDeviceTcpPort(a, env)}:${a.unitId}`]
        }
        case 'canopen':
            return [`node:${(address as CanopenNodeAddress).nodeId}`]
        case 'bacnet-ip':
            // Device instance уникален во всей сети BACnet
            return [`device:${(address as BacnetIpAddress).deviceInstance}`]
        case 'bacnet-mstp': {
            const a = address as BacnetMstpAddress
            return [`device:${a.deviceInstance}`, `mac:${a.mac}`]
        }
        case 'ethernet-ip': {
            const a = address as EthernetIpAddress
            return [`eip:${a.host}:${getEthernetIpDevicePort(a, env)}`]
        }
    }
}

export function getDeviceAddressKey(address: DeviceAddress, env: ProjectEnvironment): string {
    return getDeviceAddressKeys(address, env)[0]
}

/** "5", "192.168.1.10 · 3", "12", "192.168.1.20 · #700", "MAC 5 · #700" */
export function formatDeviceAddress(address: DeviceAddress, env: ProjectEnvironment): string {
    switch (env.kind) {
        case 'modbus-rtu':
            return String((address as ModbusRtuAddress).slaveId)
        case 'modbus-tcp': {
            const a = address as ModbusTcpAddress
            const port = getDeviceTcpPort(a, env)
            return `${a.host}${port !== env.protocol.port ? `:${port}` : ''} · ${a.unitId}`
        }
        case 'canopen':
            return String((address as CanopenNodeAddress).nodeId)
        case 'bacnet-ip': {
            const a = address as BacnetIpAddress
            const port = getBacnetDevicePort(a, env)
            const route = a.route ? ` → ${a.route.network}:${a.route.mac}` : ''
            return `${a.host}${port !== env.protocol.port ? `:${port}` : ''}${route} · #${a.deviceInstance}`
        }
        case 'bacnet-mstp': {
            const a = address as BacnetMstpAddress
            return `MAC ${a.mac} · #${a.deviceInstance}`
        }
        case 'ethernet-ip': {
            const a = address as EthernetIpAddress
            const port = getEthernetIpDevicePort(a, env)
            return `${a.host}${port !== env.protocol.port ? `:${port}` : ''}`
        }
    }
}

// =============================================================================
// РОЛИ ПОДКЛЮЧЕНИЯ
// =============================================================================

/** Новый адрес после записи параметра с ролью. null — роль не меняет адрес в этом окружении. */
export function applyAddressRole(
    env: ProjectEnvironment,
    address: DeviceAddress,
    role: ConnectionRole,
    value: number
): DeviceAddress | null {
    switch (role) {
        case 'modbus.slaveId':
            if (env.kind === 'modbus-rtu') return { slaveId: value }
            if (env.kind === 'modbus-tcp') return { ...(address as ModbusTcpAddress), unitId: value }
            return null
        case 'canopen.nodeId':
            return env.kind === 'canopen' ? { nodeId: value } : null
        case 'bacnet.deviceInstance':
            if (env.kind === 'bacnet-ip') return { ...(address as BacnetIpAddress), deviceInstance: value }
            if (env.kind === 'bacnet-mstp') return { ...(address as BacnetMstpAddress), deviceInstance: value }
            return null
        case 'bacnet.mstp.mac':
            return env.kind === 'bacnet-mstp' ? { ...(address as BacnetMstpAddress), mac: value } : null
        default:
            return null
    }
}

/**
 * Предлагаемое изменение канала окружения после записи параметра шины.
 * Применяет пользователь: шина общая, а устройство часто применяет настройки только после перезапуска.
 */
export function getLinkPatchForRole(
    env: ProjectEnvironment,
    role: ConnectionRole,
    value: number
): Record<string, number> | null {
    switch (role) {
        case 'modbus.rtu.baudRate':
            return env.kind === 'modbus-rtu' ? { baudRate: value } : null
        case 'modbus.rtu.dataBits':
            return env.kind === 'modbus-rtu' && (value === 7 || value === 8) ? { dataBits: value } : null
        case 'modbus.rtu.stopBits':
            return env.kind === 'modbus-rtu' && (value === 1 || value === 2) ? { stopBits: value } : null
        case 'canopen.bitrate':
            return env.kind === 'canopen' ? { bitrate: value } : null
        case 'bacnet.mstp.baudRate':
            return env.kind === 'bacnet-mstp' ? { baudRate: value } : null
        default:
            // Код чётности у разных производителей разный — сопоставить нельзя
            return null
    }
}