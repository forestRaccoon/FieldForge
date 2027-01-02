import {
    getModbusSpan,
    getProfileByteOrder,
    isBitArea,
    type ByteOrder,
    type ModbusArea,
    type ParameterType,
    type ParameterValue,
    type Profile,
    type ProfileParameter,
} from '@core/models'
import { decodeRegisters, encodeRegisters } from '@core/protocols/modbus/registers'
import type { RegisterImage } from '@core/protocols/modbus/slave'
import { fromWire, toWire, type WireValue } from '@core/values'
import { applyStatus, fillValues, simParameter, simulatedParameters, type SimValues } from './values'

/**
 * Устройство-имитатор Modbus по профилю: регистры всех параметров со значениями по умолчанию или из проекта (stored),
 * отпечаток и идентификация (программа опознаёт модель), «работа» и «авария» — по описанию статуса в профиле.
 * Команды (пуск по слову управления и т. п.) не исполняются: записанное просто хранится.
 */
export class SimDevice implements SimValues {
    readonly params = new Map<string, ProfileParameter>()

    constructor(
        readonly profile: Profile,
        readonly image: RegisterImage,
        stored?: Record<string, ParameterValue>,
        private readonly byteOrder: ByteOrder = getProfileByteOrder(profile)
    ) {
        for (const p of simulatedParameters(profile)) {
            const location = p.address.modbus
            const span = location ? getModbusSpan(location.area, p.type) : null
            if (!location || span === null) continue
            this.params.set(p.key, p)
            image.define(location.area, location.register, span)
        }
        fillValues(this, stored)
        for (const e of profile.identification.modbus?.fingerprint ?? []) {
            const span = getModbusSpan(e.address.area, e.type)
            if (span === null) continue
            image.define(e.address.area, e.address.register, span)
            const expected = Array.isArray(e.expected) ? e.expected[0] : e.expected
            image.write(e.address.area, e.address.register, this.encode(e.address.area, expected, e.type, span))
        }
        const id = profile.identification.modbus?.deviceId
        if (id) {
            image.deviceId = new Map([
                [0x00, id.vendorName],
                [0x01, id.productName],
                [0x02, profile.version],
                [0x04, id.productName],
            ])
        }
    }

    /** Каноническое значение параметра из регистров; null — не декодируется. */
    get(key: string): ParameterValue | null {
        const p = simParameter(this, key)
        const location = p?.address.modbus
        const span = location ? getModbusSpan(location.area, p!.type) : null
        if (!p || !location || span === null) return null
        const raw = this.image.read(location.area, location.register, span)
        if (!raw) return null
        try {
            return fromWire(p, 'modbus', isBitArea(location.area) ? raw[0] : decodeRegisters(raw, p.type, this.byteOrder))
        } catch {
            return null
        }
    }

    /** Кладёт значение в регистры; ошибка кодека (вне диапазона типа) пробрасывается. */
    set(key: string, value: ParameterValue): void {
        const p = simParameter(this, key)
        if (!p) throw new Error(`У профиля нет параметра ${key}`)
        const location = p.address.modbus!
        const span = getModbusSpan(location.area, p.type)!
        this.image.write(location.area, location.register, this.encode(location.area, toWire(p, 'modbus', value), p.type, span))
    }

    applyStatus(running: boolean, fault: boolean): void {
        applyStatus(this, running, fault)
    }

    private encode(area: ModbusArea, value: WireValue, type: ParameterType, span: number): number[] {
        return isBitArea(area) ? [Number(value) ? 1 : 0] : encodeRegisters(value, type, this.byteOrder, span)
    }
}
