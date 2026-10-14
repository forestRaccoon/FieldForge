import { z } from 'zod'
import { intOrHex } from './common.schema'
import { PROTOCOL_FAMILIES, type ProtocolFamily } from './protocol'
import type { ParameterType } from './type.schema'

// =============================================================================
// MODBUS
// =============================================================================

export const MODBUS_AREAS = ['holding', 'input', 'coil', 'discrete'] as const
export type ModbusArea = (typeof MODBUS_AREAS)[number]

export const MODBUS_MAX_ADDRESS = 0xffff
/** Предел спецификации для 0x03/0x04. */
export const MODBUS_MAX_READ_REGISTERS = 125
/** Предел спецификации для 0x01/0x02. */
export const MODBUS_MAX_READ_BITS = 2000

/**
 * register — PDU-адрес с нуля (не нотация «4xxxx»).
 * Для coil/discrete — номер бита.
 */
export const ModbusAddressSchema = z
    .object({
        area: z.enum(MODBUS_AREAS),
        register: intOrHex(0, MODBUS_MAX_ADDRESS),
    })
    .strict()
export type ModbusAddress = z.infer<typeof ModbusAddressSchema>

export function isBitArea(area: ModbusArea): boolean {
    return area === 'coil' || area === 'discrete'
}

export function isReadOnlyArea(area: ModbusArea): boolean {
    return area === 'input' || area === 'discrete'
}

/**
 * Сколько регистров (или битов для coil/discrete) занимает значение.
 * null — тип нельзя разместить в этой области.
 */
export function getModbusSpan(area: ModbusArea, type: ParameterType): number | null {
    if (isBitArea(area)) return type.kind === 'bool' ? 1 : null
    switch (type.kind) {
        case 'bool':
            return null
        case 'int':
            return type.size === 1 ? null : type.size / 2
        case 'float':
            return type.size / 2
        case 'string':
        case 'octets':
            return Math.ceil(type.maxSize / 2)
    }
}

// =============================================================================
// CANOPEN
// =============================================================================

export const CanopenAddressSchema = z
    .object({
        index: intOrHex(0x1000, 0xffff),
        subindex: intOrHex(0, 0xff),
    })
    .strict()
export type CanopenAddress = z.infer<typeof CanopenAddressSchema>

// =============================================================================
// BACNET
// =============================================================================

export const BACNET_OBJECT_TYPES = [
    'analogInput',
    'analogOutput',
    'analogValue',
    'binaryInput',
    'binaryOutput',
    'binaryValue',
    'multiStateInput',
    'multiStateOutput',
    'multiStateValue',
    'device',
] as const
export type BacnetObjectType = (typeof BACNET_OBJECT_TYPES)[number]

export const BACNET_PROPERTIES = [
    'presentValue',
    'objectName',
    'description',
    'modelName',
    'vendorName',
    'firmwareRevision',
    'applicationSoftwareVersion',
    'location',
] as const
export type BacnetProperty = (typeof BACNET_PROPERTIES)[number]

export const BACNET_MAX_INSTANCE = 4194302

export type BacnetValueClass = 'analog' | 'binary' | 'multiState' | 'device'
export type BacnetObjectRole = 'input' | 'output' | 'value' | 'device'

export function getBacnetValueClass(type: BacnetObjectType): BacnetValueClass {
    if (type === 'device') return 'device'
    if (type.startsWith('analog')) return 'analog'
    if (type.startsWith('binary')) return 'binary'
    return 'multiState'
}

export function getBacnetObjectRole(type: BacnetObjectType): BacnetObjectRole {
    if (type === 'device') return 'device'
    if (type.endsWith('Input')) return 'input'
    if (type.endsWith('Output')) return 'output'
    return 'value'
}

/** Все свойства, кроме presentValue, в фазе 0 — строковые. */
export function isBacnetStringProperty(property: BacnetProperty): boolean {
    return property !== 'presentValue'
}

const DEVICE_ONLY_PROPERTIES = new Set<BacnetProperty>([
    'modelName',
    'vendorName',
    'firmwareRevision',
    'applicationSoftwareVersion',
    'location',
])

export const BacnetAddressSchema = z
    .object({
        objectType: z.enum(BACNET_OBJECT_TYPES),
        /** Отсутствует для device: подставляется instance устройства из проекта. */
        instance: z.number().int().min(0).max(BACNET_MAX_INSTANCE).optional(),
        property: z.enum(BACNET_PROPERTIES),
        /** Только для multiState* с valueType "enum": на проводе значение + enumOffset. */
        enumOffset: z.number().int().min(0).max(255).optional(),
        /** Только для analog*.presentValue: переопределение масштаба, по умолчанию 1. */
        scale: z.number().positive().finite().optional(),
    })
    .strict()
    .superRefine((a, ctx) => {
        const add = (path: string, message: string) =>
            ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message })
        const valueClass = getBacnetValueClass(a.objectType)

        if (a.objectType === 'device') {
            if (a.instance !== undefined) {
                add('instance', 'Для objectType "device" instance не указывается: он берётся из адреса устройства в проекте')
            }
            if (a.property === 'presentValue') {
                add('property', 'У объекта device нет свойства presentValue')
            }
        } else {
            if (a.instance === undefined) {
                add('instance', `Для objectType "${a.objectType}" instance обязателен`)
            }
            if (DEVICE_ONLY_PROPERTIES.has(a.property)) {
                add('property', `Свойство ${a.property} есть только у объекта device`)
            }
        }

        if (a.enumOffset !== undefined && valueClass !== 'multiState') {
            add('enumOffset', 'enumOffset применим только к multiStateInput, multiStateOutput и multiStateValue')
        }
        if (a.scale !== undefined && !(valueClass === 'analog' && a.property === 'presentValue')) {
            add('scale', 'scale применим только к presentValue объектов analog*')
        }
    })
export type BacnetAddress = z.infer<typeof BacnetAddressSchema>

// =============================================================================
// ETHERNET/IP (CIP: класс / экземпляр / атрибут)
// =============================================================================

export const CipAddressSchema = z
    .object({
        class: intOrHex(1, 0xffff),
        instance: intOrHex(0, 0xffff),
        attribute: intOrHex(1, 0xffff),
    })
    .strict()
export type CipAddress = z.infer<typeof CipAddressSchema>

// =============================================================================
// АДРЕС ПАРАМЕТРА (карта по семействам)
// =============================================================================

export const ParameterAddressSchema = z
    .object({
        modbus: ModbusAddressSchema.optional(),
        canopen: CanopenAddressSchema.optional(),
        bacnet: BacnetAddressSchema.optional(),
        'ethernet-ip': CipAddressSchema.optional(),
    })
    .strict()
export type ParameterAddress = z.infer<typeof ParameterAddressSchema>

export function getAddressFamilies(address: ParameterAddress): ProtocolFamily[] {
    return PROTOCOL_FAMILIES.filter((f) => address[f] !== undefined)
}

// =============================================================================
// ФОРМАТИРОВАНИЕ АДРЕСОВ ДЛЯ UI
// =============================================================================

export type AddressFormat = 'dec' | 'hex'

function toHex(n: number, width: number): string {
    return `0x${n.toString(16).toUpperCase().padStart(width, '0')}`
}

const MODBUS_AREA_PREFIX: Record<ModbusArea, string> = {
    holding: 'HR',
    input: 'IR',
    coil: 'CO',
    discrete: 'DI',
}

const BACNET_SHORT: Record<BacnetObjectType, string> = {
    analogInput: 'AI',
    analogOutput: 'AO',
    analogValue: 'AV',
    binaryInput: 'BI',
    binaryOutput: 'BO',
    binaryValue: 'BV',
    multiStateInput: 'MSI',
    multiStateOutput: 'MSO',
    multiStateValue: 'MSV',
    device: 'DEV',
}

/** HR 0xA001 / HR 40961 */
export function formatModbusAddress(a: ModbusAddress, format: AddressFormat): string {
    const n = format === 'hex' ? toHex(a.register, 4) : String(a.register)
    return `${MODBUS_AREA_PREFIX[a.area]} ${n}`
}

/** 0x2000:01 / 8192:1 */
export function formatCanopenAddress(a: CanopenAddress, format: AddressFormat): string {
    return format === 'hex'
        ? `${toHex(a.index, 4)}:${a.subindex.toString(16).toUpperCase().padStart(2, '0')}`
        : `${a.index}:${a.subindex}`
}

/** AV:8, MSV:1, DEV.firmwareRevision */
export function formatBacnetAddress(a: BacnetAddress): string {
    const obj = a.objectType === 'device' ? 'DEV' : `${BACNET_SHORT[a.objectType]}:${a.instance}`
    return a.property === 'presentValue' ? obj : `${obj}.${a.property}`
}

/** 0x8B/0x01/0x69 / 139/1/105 */
export function formatCipAddress(a: CipAddress, format: AddressFormat): string {
    return format === 'hex'
        ? `${toHex(a.class, 2)}/${toHex(a.instance, 2)}/${toHex(a.attribute, 2)}`
        : `${a.class}/${a.instance}/${a.attribute}`
}

/** null — у параметра нет адреса для этого семейства. */
export function formatParameterAddress(
    address: ParameterAddress,
    family: ProtocolFamily,
    format: AddressFormat
): string | null {
    switch (family) {
        case 'modbus':
            return address.modbus ? formatModbusAddress(address.modbus, format) : null
        case 'canopen':
            return address.canopen ? formatCanopenAddress(address.canopen, format) : null
        case 'bacnet':
            return address.bacnet ? formatBacnetAddress(address.bacnet) : null
        case 'ethernet-ip':
            return address['ethernet-ip'] ? formatCipAddress(address['ethernet-ip'], format) : null
    }
}