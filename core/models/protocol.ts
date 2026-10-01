// =============================================================================
// ПРОТОКОЛЫ И СЕМЕЙСТВА
// =============================================================================
//
// Протокол — конкретный вариант связи (modbus-rtu, modbus-tcp, ...).
// Семейство — общий язык адресов: у modbus-rtu и modbus-tcp адреса одинаковые.
// В профиле address / defaults / identification группируются по семействам.

export const PROTOCOLS = ['modbus-rtu', 'modbus-tcp', 'canopen', 'bacnet-ip'] as const
export type Protocol = (typeof PROTOCOLS)[number]

export const PROTOCOL_FAMILIES = ['modbus', 'canopen', 'bacnet'] as const
export type ProtocolFamily = (typeof PROTOCOL_FAMILIES)[number]

export const FAMILY_LABELS: Record<ProtocolFamily, string> = {
    modbus: 'Modbus',
    canopen: 'CANopen',
    bacnet: 'BACnet',
}

const FAMILY_BY_PROTOCOL: Record<Protocol, ProtocolFamily> = {
    'modbus-rtu': 'modbus',
    'modbus-tcp': 'modbus',
    canopen: 'canopen',
    'bacnet-ip': 'bacnet',
}

export function getProtocolFamily(protocol: Protocol): ProtocolFamily {
    return FAMILY_BY_PROTOCOL[protocol]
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

/**
 * Семейства, где значение передаётся «сырым» и кодируется по type/scale профиля.
 * В BACnet тип значения задаётся объектом, а scale по умолчанию 1.
 */
export function isRawValueFamily(family: ProtocolFamily): boolean {
    return family !== 'bacnet'
}