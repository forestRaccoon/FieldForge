import {
    getParameterDefault,
    matchesStatusCondition,
    resolveParameter,
    type ParameterValue,
    type Profile,
    type ProfileParameter,
    type ProfileStatusCondition,
} from '@core/models'

/** Значение, с которого начинается параметр без default: 0, первый вариант перечня, пустая строка. */
function initialValue(p: ProfileParameter): ParameterValue | undefined {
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
    /** null — устройство без профиля (своя таблица): параметров и статуса нет. */
    readonly profile: Profile | null
    readonly params: Map<string, ProfileParameter>
    get(key: string): ParameterValue | null
    /** Ошибка кодека (вне диапазона типа) пробрасывается. */
    set(key: string, value: ParameterValue): void
}

/** Команды — первыми: на общих с ними адресах начальное значение задают мониторинг и настройки. */
export function simulatedParameters(profile: Profile): ProfileParameter[] {
    return [...profile.control.parameters, ...profile.monitoring.parameters, ...profile.configuration.parameters]
}

/** Параметр с вариантом по значениям самого имитатора: масштаб тот же, с каким его прочитает программа. */
export function simParameter(sim: SimValues, key: string): ProfileParameter | undefined {
    const p = sim.params.get(key)
    return (
        p &&
        resolveParameter(p, (source) => {
            const value = sim.get(source)
            return typeof value === 'number' ? value : undefined
        })
    )
}

/**
 * Начальные значения: по умолчанию, поверх — stored (сохранённые в проекте).
 * Параметры с вариантами — после остальных: их масштаб зависит от уже заданных источников.
 */
export function fillValues(sim: SimValues, stored: Record<string, ParameterValue> = {}): void {
    const all = [...sim.params.values()]
    for (const scaled of [false, true]) {
        const group = all.filter((p) => (p.valueType === 'numeric' && p.variants !== undefined) === scaled)
        for (const { key } of group) {
            const value = initialValue(simParameter(sim, key)!)
            if (value !== undefined) trySet(sim, key, value)
        }
        for (const { key } of group) if (stored[key] !== undefined) trySet(sim, key, stored[key])
    }
}

/** Состояние из переключателей: авария останавливает работу, как у настоящего привода. */
export function applyStatus(sim: SimValues, running: boolean, fault: boolean): void {
    const status = sim.profile?.status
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
        trySet(sim, p.key, next)
    } else {
        trySet(sim, p.key, on ? c.data[0] : idleValue(sim, p))
    }
}

/** Значение «ни работа, ни авария» для того же параметра: вариант перечня вне всех условий статуса или наименьшее число. */
function idleValue(sim: SimValues, p: ProfileParameter): number {
    const status = sim.profile!.status!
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
    trySet(sim, key, on ? (keys.length ? Math.min(...keys) : 1) : 0)
}

/** Значение не кодируется в тип параметра — остаётся прежнее. */
function trySet(sim: SimValues, key: string, value: ParameterValue): void {
    try {
        sim.set(key, value)
    } catch {
        // прежнее значение
    }
}
