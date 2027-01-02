import {
    AppError,
    BACNET_SIM_TYPES,
    bacnetObjectLabel,
    type BenchBacnetSimDevice,
    type BenchBacnetSimState,
    type ParameterValue,
    type Profile,
    type ProfileParameter,
} from '@core/models'
import {
    OBJECT_TYPE_CODES,
    SERVICE_READ_PROPERTY,
    SERVICE_WRITE_PROPERTY,
    apduAbort,
    apduError,
    apduReadPropertyAck,
    apduReject,
    apduSimpleAck,
    decodePropertyRequest,
    type Apdu,
    type AppValue,
    type PropertyRequest,
} from '@core/protocols/bacnet/encoding'
import { fromWire, localize, toWire } from '@core/values'
import { applyStatus, fillValues, simulatedParameters, type SimValues } from './values'

const DEVICE = 8
const WILDCARD_INSTANCE = 4194303
const ANALOG = [0, 1, 2]
const BINARY = [3, 4, 5]
const INPUTS = [0, 3, 13]
/** numberOfStates у multi-state: presentValue 1…16. */
const STATES = 16
const MAX_APDU = 1476

type Result = { values: AppValue[] } | { error: [number, number] }
const UNKNOWN_OBJECT: Result = { error: [1, 31] }
const UNKNOWN_PROPERTY: Result = { error: [2, 32] }
const WRITE_DENIED: Result = { error: [2, 40] }
const INVALID_TYPE: Result = { error: [2, 9] }
const OUT_OF_RANGE: Result = { error: [2, 37] }
const INVALID_INDEX: Result = { error: [2, 42] }
const NOT_ARRAY: Result = { error: [2, 50] }

/** Свойство: значение, BACnetARRAY (читается и по индексу) или список. */
type Prop = AppValue | { array: AppValue[] } | { list: AppValue[] }

/** Единицы профиля (по английскому обозначению) → BACnetEngineeringUnits; остальное — no-units. */
const UNITS: Record<string, number> = {
    mA: 2,
    A: 3,
    'Ω': 4,
    V: 5,
    kWh: 19,
    Hz: 27,
    W: 47,
    kW: 48,
    Pa: 53,
    kPa: 54,
    bar: 55,
    '°C': 62,
    h: 71,
    min: 72,
    s: 73,
    '%': 98,
    rpm: 104,
    'm³/h': 135,
}

interface SimObject {
    type: number
    instance: number
    name: string
    units: number | null
    /** presentValue у некомандуемых, relinquishDefault у командуемых. */
    value: number
    /** 16 приоритетов у командуемых (выходы и value-объекты), у входов — null. */
    slots: Array<number | null> | null
}

const keyOf = (type: number, instance: number) => `${type}:${instance}`
const presentValue = (o: SimObject) => o.slots?.find((v) => v !== null) ?? o.value
const activePriority = (o: SimObject) => {
    const i = o.slots?.findIndex((v) => v !== null) ?? -1
    return i >= 0 ? i + 1 : null
}

function newObject(type: number, instance: number, name: string, units: number | null): SimObject {
    return { type, instance, name, units, value: type === 13 || type === 14 || type === 19 ? 1 : 0, slots: INPUTS.includes(type) ? null : Array(16).fill(null) }
}

/** analog — REAL, binary — ENUMERATED, multi-state — UNSIGNED. */
function kindOf(type: number): 'real' | 'enumerated' | 'unsigned' {
    return ANALOG.includes(type) ? 'real' : BINARY.includes(type) ? 'enumerated' : 'unsigned'
}

/** Значение не подходит объекту: binary — 0/1, multi-state — целое 1…16, analog — конечное число. */
function outOfRange(type: number, v: number): boolean {
    if (!Number.isFinite(v)) return true
    if (BINARY.includes(type)) return v !== 0 && v !== 1
    if (!ANALOG.includes(type)) return !Number.isInteger(v) || v < 1 || v > STATES
    return false
}

const appOf = (type: number, v: number): AppValue => ({ kind: kindOf(type), value: v })
const bits = (length: number, set: number[]) => Array.from({ length }, (_, i) => set.includes(i))

function objectProps(o: SimObject, fault: boolean): Record<number, Prop> {
    const props: Record<number, Prop> = {
        75: { kind: 'objectId', type: o.type, instance: o.instance },
        77: { kind: 'string', value: o.name },
        79: { kind: 'enumerated', value: o.type },
        85: appOf(o.type, presentValue(o)),
        111: { kind: 'bits', value: [false, fault, false, false] },
        36: { kind: 'enumerated', value: 0 },
        81: { kind: 'boolean', value: false },
    }
    if (ANALOG.includes(o.type)) props[117] = { kind: 'enumerated', value: o.units ?? 95 }
    if (!ANALOG.includes(o.type) && !BINARY.includes(o.type)) props[74] = { kind: 'unsigned', value: STATES }
    if (o.type === 3 || o.type === 4) props[84] = { kind: 'enumerated', value: 0 }
    if (o.slots) {
        props[87] = { array: o.slots.map((v): AppValue => (v === null ? { kind: 'null' } : appOf(o.type, v))) }
        props[104] = appOf(o.type, o.value)
    }
    return props
}

/** Кто это в сети и свои объекты (objects — у устройства без профиля). */
export type BacnetSimConfig = Pick<BenchBacnetSimDevice, 'instance' | 'name' | 'profile' | 'objects'>

/**
 * Устройство-имитатор BACnet: объект device и объекты — своя таблица или параметры профиля с адресом BACnet
 * (presentValue) со значениями по умолчанию или из проекта (stored). Отвечает на ReadProperty и WriteProperty.
 */
export class BacnetSim implements SimValues {
    readonly params = new Map<string, ProfileParameter>()
    readonly vendorId: number
    private readonly objects = new Map<string, SimObject>()
    private readonly vendorName: string
    private readonly modelName: string
    private readonly firmware: string
    /** Флаг fault в statusFlags всех объектов. */
    private fault = false

    constructor(
        public config: BacnetSimConfig,
        readonly profile: Profile | null,
        stored?: Record<string, ParameterValue>
    ) {
        if (!profile) {
            for (const o of config.objects) this.objects.set(keyOf(o.objectType, o.instance), newObject(o.objectType, o.instance, o.name, null))
            this.vendorId = 0
            this.vendorName = 'FieldForge'
            this.modelName = 'Comms bench'
            this.firmware = '1.0'
            return
        }
        const d = profile.identification.bacnet?.deviceObject
        this.vendorId = d?.vendorId ?? 0
        this.vendorName = profile.vendor
        this.modelName = d?.modelName ?? profile.model
        // Профиль хранит начало версии («1.») — дописываем до числа
        const firmware = d?.firmwareRevision ?? profile.version
        this.firmware = firmware.endsWith('.') ? `${firmware}0` : firmware
        for (const p of simulatedParameters(profile)) {
            const b = p.address.bacnet
            if (!b || b.property !== 'presentValue' || b.instance === undefined) continue
            const type = OBJECT_TYPE_CODES[b.objectType]
            if (!BACNET_SIM_TYPES.includes(type)) continue
            const key = keyOf(type, b.instance)
            const unit = 'unit' in p ? p.unit?.en : undefined
            if (!this.objects.has(key)) this.objects.set(key, newObject(type, b.instance, localize(p.name, 'en') || p.key, unit ? (UNITS[unit] ?? null) : null))
            this.params.set(p.key, p)
        }
        fillValues(this, stored)
        for (const e of profile.identification.bacnet?.fingerprint ?? []) {
            const o = e.address.instance === undefined ? undefined : this.objects.get(keyOf(OBJECT_TYPE_CODES[e.address.objectType], e.address.instance))
            const expected = Array.isArray(e.expected) ? e.expected[0] : e.expected
            if (o && e.address.property === 'presentValue' && typeof expected === 'number') o.value = expected
        }
    }

    /** Объекты для окна стенда. */
    states(): BenchBacnetSimState['objects'] {
        return Array.from(this.objects.values(), (o) => ({
            objectType: o.type,
            instance: o.instance,
            name: o.name,
            value: presentValue(o),
            units: o.units,
            priority: activePriority(o),
        }))
    }

    get(key: string): ParameterValue | null {
        const p = this.params.get(key)
        try {
            return p ? fromWire(p, 'bacnet', presentValue(this.objectOf(p))) : null
        } catch {
            return null
        }
    }

    set(key: string, value: ParameterValue): void {
        const p = this.params.get(key)
        if (!p) throw new Error(`У профиля нет параметра ${key}`)
        const wire = toWire(p, 'bacnet', value)
        if (typeof wire !== 'number') throw new Error(`Параметр ${key}: строка в объект BACnet не записывается`)
        this.objectOf(p).value = wire
    }

    private objectOf(p: ProfileParameter): SimObject {
        return this.objects.get(keyOf(OBJECT_TYPE_CODES[p.address.bacnet!.objectType], p.address.bacnet!.instance!))!
    }

    /** Значение от человека: у командуемого объекта — relinquishDefault (записи клиентов по приоритетам остаются), у входа — presentValue. */
    setObject(objectType: number, instance: number, value: number): void {
        const o = this.objects.get(keyOf(objectType, instance))
        if (!o) throw new AppError('not-found', 'Объект имитатора не найден')
        if (outOfRange(o.type, value)) {
            throw new AppError('bad-request', BINARY.includes(o.type) ? 'Нужно 0 или 1' : ANALOG.includes(o.type) ? 'Нужно число' : `Нужно целое от 1 до ${STATES}`)
        }
        o.value = value
    }

    applyStatus(running: boolean, fault: boolean): void {
        this.fault = fault
        applyStatus(this, running, fault)
    }

    /** Значения прежнего имитатора того же устройства (правка настроек не сбрасывает записанное). */
    copyValues(old: BacnetSim): void {
        for (const [key, o] of this.objects) {
            const prev = old.objects.get(key)
            if (!prev) continue
            o.value = prev.value
            if (o.slots && prev.slots) o.slots = [...prev.slots]
        }
    }

    private read(req: PropertyRequest): Result {
        let props: Record<number, Prop> | null
        if (req.objectType === DEVICE) props = req.instance === this.config.instance || req.instance === WILDCARD_INSTANCE ? this.deviceProps() : null
        else {
            const o = this.objects.get(keyOf(req.objectType, req.instance))
            props = o ? objectProps(o, this.fault) : null
        }
        if (!props) return UNKNOWN_OBJECT
        const prop = props[req.property]
        if (prop === undefined) return UNKNOWN_PROPERTY
        if ('array' in prop) {
            if (req.index === undefined) return { values: prop.array }
            if (req.index === 0) return { values: [{ kind: 'unsigned', value: prop.array.length }] }
            const item = prop.array[req.index - 1]
            return item ? { values: [item] } : INVALID_INDEX
        }
        if (req.index !== undefined) return NOT_ARRAY
        return { values: 'list' in prop ? prop.list : [prop] }
    }

    private deviceProps(): Record<number, Prop> {
        const text = (value: string): AppValue => ({ kind: 'string', value })
        const unsigned = (value: number): AppValue => ({ kind: 'unsigned', value })
        const enumerated = (value: number): AppValue => ({ kind: 'enumerated', value })
        const self: AppValue = { kind: 'objectId', type: DEVICE, instance: this.config.instance }
        return {
            75: self,
            77: text(this.config.name),
            79: enumerated(DEVICE),
            112: enumerated(0), // operational
            121: text(this.vendorName),
            120: unsigned(this.vendorId),
            70: text(this.modelName),
            44: text(this.firmware),
            12: text(this.firmware),
            98: unsigned(1),
            139: unsigned(14),
            // readProperty, writeProperty, i-Am, who-Is
            97: { kind: 'bits', value: bits(41, [12, 15, 26, 34]) },
            96: { kind: 'bits', value: bits(60, [0, 1, 2, 3, 4, 5, 8, 13, 14, 19]) },
            76: { array: [self, ...Array.from(this.objects.values(), (o): AppValue => ({ kind: 'objectId', type: o.type, instance: o.instance }))] },
            62: unsigned(MAX_APDU),
            107: enumerated(3), // no-segmentation
            11: unsigned(3000),
            73: unsigned(3),
            30: { list: [] },
            155: unsigned(1),
        }
    }

    /** Ответ на подтверждаемый запрос; log — строка о принятой записи. */
    handle(apdu: Extract<Apdu, { type: 'confirmed-request' }>, log?: (text: string) => void): Uint8Array {
        const { invokeId, service } = apdu
        if (apdu.segmented) return apduAbort(invokeId, 4) // segmentation-not-supported
        if (service !== SERVICE_READ_PROPERTY && service !== SERVICE_WRITE_PROPERTY) return apduReject(invokeId, 9) // unrecognized-service
        let req: PropertyRequest
        try {
            req = decodePropertyRequest(apdu.payload, service === SERVICE_WRITE_PROPERTY)
        } catch {
            return apduReject(invokeId, 4) // invalid-tag
        }
        const result = service === SERVICE_READ_PROPERTY ? this.read(req) : this.write(req, log)
        if ('error' in result) return apduError(invokeId, service, result.error[0], result.error[1])
        if (service === SERVICE_WRITE_PROPERTY) return apduSimpleAck(invokeId, service)
        const ack = apduReadPropertyAck(invokeId, req, result.values)
        return ack.length > MAX_APDU ? apduAbort(invokeId, 4) : ack
    }

    /** presentValue командуемого объекта с приоритетом (по умолчанию 16); NULL — снять запись с приоритета. */
    private write(req: PropertyRequest, log?: (text: string) => void): Result {
        const o = req.objectType === DEVICE ? undefined : this.objects.get(keyOf(req.objectType, req.instance))
        if (!o) return req.objectType === DEVICE && req.instance === this.config.instance ? WRITE_DENIED : UNKNOWN_OBJECT
        if (req.property !== 85) return objectProps(o, false)[req.property] === undefined ? UNKNOWN_PROPERTY : WRITE_DENIED
        // Вход: значение задаёт имитатор (в окне), как датчик
        if (!o.slots) return WRITE_DENIED
        if (req.index !== undefined) return NOT_ARRAY
        const priority = req.priority ?? 16
        if (priority < 1 || priority > 16) return OUT_OF_RANGE
        const v = req.value!
        let next: number | null
        if (v.tag === 'null') next = null
        else if (v.tag === 'number' && v.kind === kindOf(o.type)) next = v.value
        else return INVALID_TYPE
        if (next !== null && outOfRange(o.type, next)) return OUT_OF_RANGE
        o.slots[priority - 1] = next
        log?.(`#${this.config.instance} ${bacnetObjectLabel(o.type, o.instance)}: ${next === null ? `снято с приоритета ${priority}` : `← ${next} (приоритет ${priority})`}`)
        return { values: [] }
    }
}
