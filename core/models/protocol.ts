// =============================================================================
// ПРОТОКОЛЫ, СЕМЕЙСТВА, КАНАЛЫ
// =============================================================================
//
// Протокол — конкретный вариант связи; он же вид окружения проекта.
// Семейство — общий язык адресов в профиле (modbus-rtu и modbus-tcp — одно семейство).
// Канал — физический интерфейс: последовательный порт, IP-сеть, шина CAN.

export const PROTOCOLS = ['modbus-rtu', 'modbus-tcp', 'canopen', 'bacnet-ip', 'bacnet-mstp'] as const
export type Protocol = (typeof PROTOCOLS)[number]

export const PROTOCOL_FAMILIES = ['modbus', 'canopen', 'bacnet'] as const
export type ProtocolFamily = (typeof PROTOCOL_FAMILIES)[number]

/** serial — COM-порт (RS-485/RS-232); ip — сетевой интерфейс; can — адаптер CAN. */
export const LINK_TYPES = ['serial', 'ip', 'can'] as const
export type LinkType = (typeof LINK_TYPES)[number]

export interface ProtocolInfo {
    family: ProtocolFamily
    link: LinkType
    label: string
}

export const PROTOCOL_INFO: Record<Protocol, ProtocolInfo> = {
    'modbus-rtu': { family: 'modbus', link: 'serial', label: 'Modbus RTU' },
    'modbus-tcp': { family: 'modbus', link: 'ip', label: 'Modbus TCP' },
    canopen: { family: 'canopen', link: 'can', label: 'CANopen' },
    'bacnet-ip': { family: 'bacnet', link: 'ip', label: 'BACnet/IP' },
    'bacnet-mstp': { family: 'bacnet', link: 'serial', label: 'BACnet MS/TP' },
}

export const FAMILY_LABELS: Record<ProtocolFamily, string> = {
    modbus: 'Modbus',
    canopen: 'CANopen',
    bacnet: 'BACnet',
}

export function getProtocolFamily(protocol: Protocol): ProtocolFamily {
    return PROTOCOL_INFO[protocol].family
}

export function getProtocolLinkType(protocol: Protocol): LinkType {
    return PROTOCOL_INFO[protocol].link
}

/** Уникальные семейства в порядке появления. */
export function getFamilies(protocols: readonly Protocol[]): ProtocolFamily[] {
    const result: ProtocolFamily[] = []
    for (const p of protocols) {
        const f = getProtocolFamily(p)
        if (!result.includes(f)) result.push(f)
    }
    return result
}

/** Семейства, где значение передаётся «сырым» и кодируется по type/scale профиля. */
export function isRawValueFamily(family: ProtocolFamily): boolean {
    return family !== 'bacnet'
}