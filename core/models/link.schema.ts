import { z } from 'zod'
import { SerialFormatSchema } from './common.schema'
import { CidrSchema } from './net'
import { CANOPEN_BITRATES } from './profile.schema'

// =============================================================================
// ФИЗИЧЕСКИЕ КАНАЛЫ ОКРУЖЕНИЯ
// =============================================================================

const PortFingerprintSchema = z
    .object({
        serialNumber: z.string().optional(),
        vendorId: z.string().optional(),
        productId: z.string().optional(),
    })
    .strict()

/** COM-порт: RS-485 (Modbus RTU, BACnet MS/TP) или RS-232. */
export const SerialLinkSchema = SerialFormatSchema.extend({
    type: z.literal('serial'),
    port: z.string().min(1, 'Не выбран порт'),
    /** Помогает найти адаптер, если сменилось имя порта. */
    portFingerprint: PortFingerprintSchema.optional(),
})

/** Сетевой интерфейс и подсеть (Modbus TCP, BACnet/IP). */
export const IpLinkSchema = z
    .object({
        type: z.literal('ip'),
        interfaceName: z.string().min(1, 'Не выбран сетевой интерфейс'),
        interfaceFingerprint: z.object({ macAddress: z.string().optional() }).strict().optional(),
        /** Подсеть для сканирования и широковещательных запросов. */
        network: CidrSchema,
    })
    .strict()

export const CanBitrateSchema = z
    .number()
    .int()
    .refine((v) => (CANOPEN_BITRATES as readonly number[]).includes(v), {
        message: `Допустимые скорости CAN: ${CANOPEN_BITRATES.join(', ')}`,
    })

/** USB-CAN адаптер с COM-портом и протоколом SLCAN (LAWICEL): CANable, USBtin и аналоги. */
const SlcanLinkSchema = z
    .object({
        type: z.literal('can'),
        adapter: z.literal('slcan'),
        port: z.string().min(1, 'Не выбран порт адаптера'),
        portFingerprint: PortFingerprintSchema.optional(),
        /** Скорость COM-порта адаптера. Для USB CDC не важна, для адаптеров с UART — важна. */
        serialBaudRate: z.number().int().positive().default(115200),
        bitrate: CanBitrateSchema,
    })
    .strict()

/** Linux SocketCAN: can0, can1. Скорость задаётся средствами ОС, здесь — для проверки. */
const SocketcanLinkSchema = z
    .object({
        type: z.literal('can'),
        adapter: z.literal('socketcan'),
        interface: z.string().regex(/^[a-zA-Z0-9_-]{1,15}$/, 'Имя CAN-интерфейса, например can0'),
        bitrate: CanBitrateSchema,
    })
    .strict()

export const CAN_ADAPTERS = ['slcan', 'socketcan'] as const
export type CanAdapter = (typeof CAN_ADAPTERS)[number]

export const CanLinkSchema = z.discriminatedUnion('adapter', [SlcanLinkSchema, SocketcanLinkSchema])

export type SerialLinkConfig = z.infer<typeof SerialLinkSchema>
export type IpLinkConfig = z.infer<typeof IpLinkSchema>
export type CanLinkConfig = z.infer<typeof CanLinkSchema>
export type LinkConfig = SerialLinkConfig | IpLinkConfig | CanLinkConfig

// =============================================================================
// ХЕЛПЕРЫ
// =============================================================================

/**
 * Физический ресурс, который нельзя занять дважды (COM-порт, CAN-интерфейс).
 * null — ресурс разделяемый (сетевой интерфейс).
 */
export function getLinkResource(link: LinkConfig): string | null {
    switch (link.type) {
        case 'serial':
            return `serial:${link.port}`
        case 'can':
            return link.adapter === 'slcan' ? `serial:${link.port}` : `can:${link.interface}`
        case 'ip':
            return null
    }
}

function formatBitrate(bps: number): string {
    return bps >= 1_000_000 ? `${bps / 1_000_000} Mbit/s` : `${bps / 1000} kbit/s`
}

/** "COM3 @ 19200 8N1", "Ethernet · 192.168.1.0/24", "COM5 (SLCAN) @ 250 kbit/s" */
export function describeLink(link: LinkConfig): string {
    switch (link.type) {
        case 'serial': {
            const parity = link.parity === 'none' ? 'N' : link.parity === 'even' ? 'E' : 'O'
            return `${link.port} @ ${link.baudRate} ${link.dataBits}${parity}${link.stopBits}`
        }
        case 'ip':
            return `${link.interfaceName} · ${link.network}`
        case 'can':
            return link.adapter === 'slcan'
                ? `${link.port} (SLCAN) @ ${formatBitrate(link.bitrate)}`
                : `${link.interface} @ ${formatBitrate(link.bitrate)}`
    }
}