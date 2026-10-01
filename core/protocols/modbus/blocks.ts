import {
    getModbusSpan,
    isBitArea,
    isReadable,
    MODBUS_MAX_READ_BITS,
    MODBUS_MAX_READ_REGISTERS,
    type ModbusAddress,
    type ModbusArea,
    type ProfileParameter,
} from '@core/models'
import { ProtocolError } from '../errors'

export interface PlannedItem {
    parameter: ProfileParameter
    address: ModbusAddress
    /** Регистров (или битов) на параметр. */
    span: number
}

export interface ReadBlock {
    area: ModbusArea
    start: number
    count: number
    items: PlannedItem[]
}

export interface ReadPlan {
    blocks: ReadBlock[]
    /** Параметры, которые нельзя прочитать по Modbus. */
    rejected: Array<{ parameter: ProfileParameter; error: ProtocolError }>
}

/**
 * Собирает параметры в блоки смежных адресов внутри каждой области.
 * Пропуски между адресами не захватываются: чтение несуществующего регистра даёт исключение.
 * Параметр длиннее предела (строка) читается отдельным блоком.
 */
export function planReadBlocks(parameters: ProfileParameter[], maxRegisters: number): ReadPlan {
    const rejected: ReadPlan['rejected'] = []
    const byArea = new Map<ModbusArea, PlannedItem[]>()
    const seen = new Set<string>()

    for (const parameter of parameters) {
        if (seen.has(parameter.key)) continue
        seen.add(parameter.key)

        const address = parameter.address.modbus
        if (!address) {
            rejected.push({ parameter, error: new ProtocolError('unsupported', `У параметра ${parameter.key} нет адреса Modbus`) })
            continue
        }
        if (!isReadable(parameter)) {
            rejected.push({ parameter, error: new ProtocolError('unsupported', `Параметр ${parameter.key} только для записи`) })
            continue
        }
        const span = getModbusSpan(address.area, parameter.type)
        if (span === null) {
            rejected.push({ parameter, error: new ProtocolError('unsupported', `Тип параметра ${parameter.key} не размещается в ${address.area}`) })
            continue
        }

        const list = byArea.get(address.area) ?? []
        list.push({ parameter, address, span })
        byArea.set(address.area, list)
    }

    const registerLimit = Math.max(1, Math.min(maxRegisters, MODBUS_MAX_READ_REGISTERS))
    const blocks: ReadBlock[] = []

    for (const [area, items] of byArea) {
        items.sort((a, b) => a.address.register - b.address.register)
        const limit: number = isBitArea(area) ? MODBUS_MAX_READ_BITS : registerLimit
        let current: ReadBlock | null = null

        for (const item of items) {
            const start: number = item.address.register
            const end: number = start + item.span - 1

            if (current !== null) {
                const currentEnd: number = current.start + current.count - 1
                const merged: number = end - current.start + 1
                if (start === currentEnd + 1 && merged <= limit) {
                    current.count = merged
                    current.items.push(item)
                    continue
                }
                blocks.push(current)
            }
            current = { area, start, count: item.span, items: [item] }
        }

        if (current !== null) blocks.push(current)
    }

    return { blocks, rejected }
}

/** Делит блок пополам по параметрам (параметр никогда не разрезается). */
export function splitBlock(block: ReadBlock): [ReadBlock, ReadBlock] {
    const mid = Math.ceil(block.items.length / 2)
    return [makeBlock(block.area, block.items.slice(0, mid)), makeBlock(block.area, block.items.slice(mid))]
}

function makeBlock(area: ModbusArea, items: PlannedItem[]): ReadBlock {
    const first = items[0]
    const last = items[items.length - 1]
    const start = first.address.register
    return { area, start, count: last.address.register + last.span - start, items }
}