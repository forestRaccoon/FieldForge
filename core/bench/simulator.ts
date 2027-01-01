import {
    getModbusSpan,
    getParameterDefault,
    getProfileByteOrder,
    isBitArea,
    matchesStatusCondition,
    type ByteOrder,
    type ModbusArea,
    type ParameterType,
    type ParameterValue,
    type Profile,
    type ProfileParameter,
    type ProfileStatusCondition,
} from '@core/models'
import { decodeRegisters, encodeRegisters } from '@core/protocols/modbus/registers'
import type { RegisterImage } from '@core/protocols/modbus/slave'
import { fromWire, toWire, type WireValue } from '@core/values'

/** Значение, с которого начинается параметр без default: 0, первый вариант перечня, пустая строка. */
export function initialValue(p: ProfileParameter): ParameterValue | undefined {
    const d = getParameterDefault(p)
    if (d !== undefined) return d
    switch (p.valueType) {
        case 'enum': {
            const keys = Object.keys(p.values).map(Number)
            return keys.includes(0) || keys.length === 0 ? 0 : Math.min(...keys)
        }
        case 'text':
            return ''
        case 'bytes':
            return undefined
        default:
            return 0
    }
}

/** Параметры имитатора по ключу в единицах профиля: по ним «Работа» и «Авария» ставятся одинаково для Modbus и BACnet. */
export interface SimValues {
    readonly profile: Profile
    readonly params: Map<string, ProfileParameter>
    get(key: string): ParameterValue | null
    /** Ошибка кодека (вне диапазона типа) пробрасывается. */
    set(key: string, value: ParameterValue): void
}

/** Состояние из переключателей: авария останавливает работу, как у настоящего привода. */
export function applyStatus(sim: SimValues, running: boolean, fault: boolean): void {
    const status = sim.profile.status
    if (!status) return
    setCondition(sim, status, running && !fault)
    if (!status.fault) return
    setCondition(sim, status.fault, fault)
    const code = status.fault.code
    if (code && code !== status.fault.source) setFaultCode(sim, code, fault)
}

function setCondition(sim: SimValues, c: ProfileStatusCondition, on: boolean): void {
    const p = sim.params.get(c.source)
    const current = sim.get(c.source)
    if (!p || typeof current !== 'number' || matchesStatusCondition(c, current) === on) return
    if (c.mode === 'bit') {
        // Включить — первый бит условия; выключить — все его биты
        const next = on ? current + 2 ** c.data[0] : c.data.reduce((v, bit) => (Math.floor(v / 2 ** bit) % 2 ? v - 2 ** bit : v), current)
        trySet(sim, p, next)
    } else {
        trySet(sim, p, on ? c.data[0] : idleValue(sim, p))
    }
}

/** Значение «ни работа, ни авария» для того же параметра: вариант перечня вне всех условий статуса или наименьшее число. */
function idleValue(sim: SimValues, p: ProfileParameter): number {
    const status = sim.profile.status!
    const taken = new Set([status, status.fault].filter((c) => c?.source === p.key).flatMap((c) => c!.data))
    const keys = p.valueType === 'enum' ? Object.keys(p.values).map(Number).sort((a, b) => a - b) : []
    const free = keys.find((k) => !taken.has(k))
    if (free !== undefined) return free
    let n = 0
    while (taken.has(n)) n++
    return n
}

function setFaultCode(sim: SimValues, key: string, on: boolean): void {
    const p = sim.params.get(key)
    const current = sim.get(key)
    // Код уже есть (или его уже нет) — не трогаем: его могли поставить вручную
    if (!p || (typeof current === 'number' && current !== 0) === on) return
    const keys = p.valueType === 'enum' ? Object.keys(p.values).map(Number).filter((k) => k > 0) : []
    trySet(sim, p, on ? (keys.length ? Math.min(...keys) : 1) : 0)
}

/** Значение не кодируется в тип параметра — остаётся прежнее. */
export function trySet(sim: SimValues, p: ProfileParameter, value: ParameterValue): void {
    try {
        sim.set(p.key, value)
    } catch {
        // прежнее значение
    }
}

/**
 * Устройство-имитатор по профилю: регистры всех параметров со значениями по умолчанию,
 * отпечаток и идентификация (программа опознаёт модель), «работа» и «авария» — по описанию статуса в профиле.
 * Команды (пуск по слову управления и т. п.) не исполняются: записанное просто хранится.
 */
export class SimDevice implements SimValues {
    readonly params = new Map<string, ProfileParameter>()
    private readonly byteOrder: ByteOrder

    constructor(
        readonly profile: Profile,
        private readonly image: RegisterImage
    ) {
        this.byteOrder = getProfileByteOrder(profile)
        for (const p of [...profile.monitoring.parameters, ...profile.configuration.parameters]) {
            const location = p.address.modbus
            const span = location ? getModbusSpan(location.area, p.type) : null
            if (!location || span === null || this.params.has(p.key)) continue
            this.params.set(p.key, p)
            image.define(location.area, location.register, span)
            const value = initialValue(p)
            if (value !== undefined) trySet(this, p, value)
        }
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
        const p = this.params.get(key)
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
        const p = this.params.get(key)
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
