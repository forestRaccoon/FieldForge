import { z } from 'zod'
import { UuidSchema, SlaveIdSchema, PortSchema } from './common.schema'
import { BACNET_MAX_INSTANCE, MODBUS_MAX_READ_REGISTERS } from './address.schema'
import { Ipv4Schema } from './net'
import { PROTOCOLS, type Protocol } from './protocol'
import { CanLinkSchema, IpLinkSchema, SerialLinkSchema } from './link.schema'

export const ENVIRONMENT_KINDS = PROTOCOLS
export type EnvironmentKind = Protocol

// =============================================================================
// ОБЩЕЕ
// =============================================================================

const IntervalSchema = z.number().int().min(200).max(60_000)
const BacnetInstanceSchema = z.number().int().min(0).max(BACNET_MAX_INSTANCE)

/** Поля, которые runtime использует для всех протоколов. */
function baseProtocol(timeout: number, retries: number) {
    return {
        /** Ожидание ответа, мс. */
        timeout: z.number().int().min(50).max(60_000).default(timeout),
        retries: z.number().int().min(0).max(10).default(retries),
        /** Период фонового опроса статуса, мс. */
        statusIntervalMs: IntervalSchema.default(1000),
        /** Период авто-обновления вкладки, мс. */
        watchIntervalMs: IntervalSchema.default(500),
    }
}

const EnvironmentBase = {
    id: UuidSchema,
    name: z.string().trim().min(1).max(100).optional(),
}

const instanceRange = z
    .tuple([BacnetInstanceSchema, BacnetInstanceSchema])
    .optional()
    .refine((r) => !r || r[0] <= r[1], 'Начало диапазона больше конца')

/** Приоритет записи commandable-объектов BACnet: 16 — не перекрывает автоматику. */
const WritePrioritySchema = z.number().int().min(1).max(16).default(16)

// =============================================================================
// MODBUS RTU
// =============================================================================

export const ModbusRtuEnvironmentSchema = z
    .object({
        ...EnvironmentBase,
        kind: z.literal('modbus-rtu'),
        link: SerialLinkSchema,
        protocol: z
            .object({
                ...baseProtocol(1000, 2),
                maxReadRegisters: z.number().int().min(1).max(MODBUS_MAX_READ_REGISTERS).default(10),
                /** Пауза между кадрами сверх 3.5 символа, мс. */
                interFrameDelay: z.number().int().min(0).max(1000).default(0),
            })
            .strict()
            .default({}),
        scan: z
            .object({
                timeout: z.number().int().min(20).max(10_000).default(500),
                retries: z.number().int().min(0).max(3).default(0),
                range: z
                    .tuple([SlaveIdSchema, SlaveIdSchema])
                    .default([1, 247])
                    .refine((r) => r[0] <= r[1], 'Начало диапазона больше конца'),
            })
            .strict()
            .default({}),
    })
    .strict()

// =============================================================================
// MODBUS TCP
// =============================================================================

export const ModbusTcpEnvironmentSchema = z
    .object({
        ...EnvironmentBase,
        kind: z.literal('modbus-tcp'),
        link: IpLinkSchema,
        protocol: z
            .object({
                ...baseProtocol(1000, 1),
                maxReadRegisters: z.number().int().min(1).max(MODBUS_MAX_READ_REGISTERS).default(100),
                connectTimeout: z.number().int().min(100).max(60_000).default(3000),
                /** Порт устройств по умолчанию. */
                port: PortSchema.default(502),
            })
            .strict()
            .default({}),
        scan: z
            .object({
                timeout: z.number().int().min(50).max(10_000).default(1500),
                concurrency: z.number().int().min(1).max(100).default(10),
                unitId: z.number().int().min(0).max(255).default(1),
            })
            .strict()
            .default({}),
    })
    .strict()

// =============================================================================
// CANOPEN
// =============================================================================

export const CanopenEnvironmentSchema = z
    .object({
        ...EnvironmentBase,
        kind: z.literal('canopen'),
        link: CanLinkSchema,
        protocol: z
            .object({
                /** timeout — ожидание ответа SDO. */
                ...baseProtocol(500, 1),
                /** Связь потеряна, если heartbeat не пришёл за период × factor. */
                heartbeatTimeoutFactor: z.number().min(1.1).max(10).default(2),
                /** Отправлять NMT Start узлам при подключении. */
                startNodes: z.boolean().default(false),
            })
            .strict()
            .default({}),
        scan: z
            .object({
                timeout: z.number().int().min(20).max(10_000).default(200),
                range: z
                    .tuple([z.number().int().min(1).max(127), z.number().int().min(1).max(127)])
                    .default([1, 127])
                    .refine((r) => r[0] <= r[1], 'Начало диапазона больше конца'),
            })
            .strict()
            .default({}),
    })
    .strict()

// =============================================================================
// BACNET/IP
// =============================================================================

export const BacnetIpEnvironmentSchema = z
    .object({
        ...EnvironmentBase,
        kind: z.literal('bacnet-ip'),
        link: IpLinkSchema,
        protocol: z
            .object({
                /** timeout — APDU timeout. */
                ...baseProtocol(3000, 2),
                /** Локальный UDP-порт приложения. */
                localPort: PortSchema.default(47808),
                /** Порт устройств по умолчанию. */
                port: PortSchema.default(47808),
                writePriority: WritePrioritySchema,
                /** Регистрация как foreign device, если устройства в другой подсети. */
                bbmd: z
                    .object({
                        host: Ipv4Schema,
                        port: PortSchema.default(47808),
                        ttl: z.number().int().min(30).max(65535).default(300),
                    })
                    .strict()
                    .optional(),
            })
            .strict()
            .default({}),
        scan: z
            .object({
                /** Ожидание ответов I-Am после Who-Is, мс. */
                timeout: z.number().int().min(100).max(30_000).default(3000),
                instanceRange,
            })
            .strict()
            .default({}),
    })
    .strict()

// =============================================================================
// BACNET MS/TP
// =============================================================================

export const BacnetMstpEnvironmentSchema = z
    .object({
        ...EnvironmentBase,
        kind: z.literal('bacnet-mstp'),
        link: SerialLinkSchema,
        protocol: z
            .object({
                ...baseProtocol(3000, 2),
                /** MAC-адрес приложения на шине (мастер). */
                stationMac: z.number().int().min(0).max(127).default(127),
                maxMaster: z.number().int().min(1).max(127).default(127),
                maxInfoFrames: z.number().int().min(1).max(255).default(1),
                writePriority: WritePrioritySchema,
            })
            .strict()
            .default({}),
        scan: z
            .object({
                timeout: z.number().int().min(100).max(30_000).default(3000),
                instanceRange,
            })
            .strict()
            .default({}),
    })
    .strict()

// =============================================================================
// ETHERNET/IP
// =============================================================================

export const EthernetIpEnvironmentSchema = z
    .object({
        ...EnvironmentBase,
        kind: z.literal('ethernet-ip'),
        link: IpLinkSchema,
        protocol: z
            .object({
                ...baseProtocol(1000, 1),
                connectTimeout: z.number().int().min(100).max(60_000).default(3000),
                /** Порт explicit messaging устройств по умолчанию. */
                port: PortSchema.default(44818),
            })
            .strict()
            .default({}),
        scan: z
            .object({
                /** Ожидание ответов ListIdentity, мс. */
                timeout: z.number().int().min(100).max(30_000).default(2000),
            })
            .strict()
            .default({}),
    })
    .strict()

// =============================================================================
// ОКРУЖЕНИЕ
// =============================================================================

export const EnvironmentSchema = z.discriminatedUnion('kind', [
    ModbusRtuEnvironmentSchema,
    ModbusTcpEnvironmentSchema,
    CanopenEnvironmentSchema,
    BacnetIpEnvironmentSchema,
    BacnetMstpEnvironmentSchema,
    EthernetIpEnvironmentSchema,
])

export type ProjectEnvironment = z.infer<typeof EnvironmentSchema>
export type EnvironmentInput = z.input<typeof EnvironmentSchema>
export type ModbusRtuEnvironment = z.infer<typeof ModbusRtuEnvironmentSchema>
export type ModbusTcpEnvironment = z.infer<typeof ModbusTcpEnvironmentSchema>
export type CanopenEnvironment = z.infer<typeof CanopenEnvironmentSchema>
export type BacnetIpEnvironment = z.infer<typeof BacnetIpEnvironmentSchema>
export type BacnetMstpEnvironment = z.infer<typeof BacnetMstpEnvironmentSchema>
export type EthernetIpEnvironment = z.infer<typeof EthernetIpEnvironmentSchema>
export type EnvironmentByKind<K extends EnvironmentKind> = Extract<ProjectEnvironment, { kind: K }>