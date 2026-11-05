import type { CommissioningRole } from '@core/models'

// =============================================================================
// ПРОВЕРКИ ШИЛЬДИКА В МАСТЕРЕ БЫСТРОГО ЗАПУСКА
// =============================================================================
//
// Проверка срабатывает, только если у ПЧ есть все её роли: без cos φ мощность сравнивается с √3·U·I,
// без номинала ПЧ ток не сравнивается. Значения — в инженерных единицах; мощность — в кВт.

export type CommissioningCheckCode = 'powerHigh' | 'powerLow' | 'syncSpeed' | 'slip' | 'driveCurrent'

export interface CommissioningWarning {
    code: CommissioningCheckCode
    /** Роли, к полям которых относится предупреждение. */
    roles: CommissioningRole[]
    params: Record<string, string>
}

export type MotorData = Partial<Record<CommissioningRole, number>>

/** КПД·cos φ асинхронных двигателей от 0,18 до сотен кВт с запасом: ниже — скорее ошибка в данных. */
const MIN_RATIO_WITH_COS = 0.55
const MIN_RATIO_WITHOUT_COS = 0.35
const MAX_SLIP = 0.12
const DRIVE_CURRENT_MARGIN = 1.1

/** Мощность в кВт по единице профиля; null — единица не распознана, проверка мощности пропускается. */
export function powerToKw(value: number, unit: string | undefined): number | null {
    const u = (unit ?? '').trim().toLowerCase()
    if (u === 'kw' || u === 'квт') return value
    if (u === 'w' || u === 'вт') return value / 1000
    if (u === 'hp' || u === 'л.с.') return value * 0.7457
    return null
}

const fmt = (n: number, digits = 2) => String(Number(n.toFixed(digits)))

export function checkMotorData(v: MotorData): CommissioningWarning[] {
    const out: CommissioningWarning[] = []
    const power = v['motor.ratedPower']
    const voltage = v['motor.ratedVoltage']
    const current = v['motor.ratedCurrent']
    const cos = v['motor.cosPhi']
    const frequency = v['motor.ratedFrequency']
    const speed = v['motor.ratedSpeed']
    const drive = v['drive.ratedCurrent']

    if (power && voltage && current && power > 0 && voltage > 0 && current > 0) {
        const withCos = cos !== undefined && cos > 0 && cos <= 1
        const electric = (Math.sqrt(3) * voltage * current * (withCos ? cos : 1)) / 1000
        const ratio = power / electric
        const roles: CommissioningRole[] = ['motor.ratedPower', 'motor.ratedVoltage', 'motor.ratedCurrent']
        if (withCos) roles.push('motor.cosPhi')
        const params = { power: fmt(power), electric: fmt(electric), formula: withCos ? '√3·U·I·cos φ' : '√3·U·I' }
        if (ratio > 1) out.push({ code: 'powerHigh', roles, params })
        else if (ratio < (withCos ? MIN_RATIO_WITH_COS : MIN_RATIO_WITHOUT_COS)) out.push({ code: 'powerLow', roles, params })
    }

    if (frequency && speed && frequency > 0 && speed > 0) {
        const pairs = Math.max(1, Math.round((60 * frequency) / speed))
        const sync = (60 * frequency) / pairs
        const slip = (sync - speed) / sync
        const roles: CommissioningRole[] = ['motor.ratedFrequency', 'motor.ratedSpeed']
        const params = { speed: fmt(speed, 0), sync: fmt(sync, 0), frequency: fmt(frequency, 1), slip: fmt(slip * 100, 1) }
        if (Math.abs(slip) < 0.001) out.push({ code: 'syncSpeed', roles, params })
        else if (slip < 0 || slip > MAX_SLIP) out.push({ code: 'slip', roles, params })
    }

    if (current && drive && current > drive * DRIVE_CURRENT_MARGIN) {
        out.push({ code: 'driveCurrent', roles: ['motor.ratedCurrent', 'drive.ratedCurrent'], params: { motor: fmt(current, 1), drive: fmt(drive, 1) } })
    }
    return out
}

/**
 * Время разгона и торможения до рабочей частоты top: в параметрах ПЧ оно задано до базовой частоты
 * (обычно максимальной, у ATV — номинальной частоты двигателя), а рампа линейная.
 */
export function rampTimes(r: { top: number; base: number; accel: number; decel: number }): { up: number; down: number } {
    const k = r.base > 0 ? r.top / r.base : 1
    return { up: r.accel * k, down: r.decel * k }
}
