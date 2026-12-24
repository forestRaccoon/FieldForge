import { getParameterDefault, isConnectionParameter, type ParameterValue, type Profile, type ProjectDevice } from '@core/models'
import { isDefaultValue, validateValue, valuesEqual } from '@core/values'
import { ApiClientError, type ConfigTemplate } from '@lib/api'
import type { DiffRow, DiffStatus } from './ValuesDiffTable'
import { useProjectStore } from '@lib/stores'

/** Текущее значение устройства так, как его видит пользователь: правка → прочитанное → сохранённое. */
export function effectiveValue(deviceId: string, device: ProjectDevice, key: string): ParameterValue | undefined {
    const s = useProjectStore.getState()
    const edit = s.edits[deviceId]?.[key]
    if (edit !== undefined) return edit
    const live = s.values[deviceId]?.[key]?.value
    if (live !== undefined) return live
    return device.values[key]
}

/**
 * Настройка устройства для шаблона: параметры configuration, отличающиеся от значений по умолчанию.
 * Правки тоже входят — шаблон можно подготовить без привода.
 */
export function templateValues(device: ProjectDevice, profile: Profile): Record<string, ParameterValue> {
    const out: Record<string, ParameterValue> = {}
    for (const p of profile.configuration.parameters) {
        if (isConnectionParameter(p)) continue // адрес, скорость, сеть у каждого устройства свои
        if (p.action) continue // команда (сброс, автонастройка) — не настройка
        const value = effectiveValue(device.id, device, p.key)
        if (value !== undefined && !isDefaultValue(p, value)) out[p.key] = value
    }
    return out
}

/**
 * Шаблон против текущих значений устройства. Параметры связи пропускаются (старые шаблоны могли их содержать):
 * адрес, скорость и сеть у каждого устройства свои. Команд (сброс к заводским, автонастройка) из старых шаблонов
 * в строках нет вовсе: их запись сбросила бы привод.
 */
export function templateRows(template: ConfigTemplate, profile: Profile, deviceId: string, device: ProjectDevice): DiffRow[] {
    const byKey = new Map(profile.configuration.parameters.map((p) => [p.key, p]))
    const entries = Object.entries(template.values).filter(([key]) => !byKey.get(key)?.action)
    return entries.map(([key, value]) => {
        const parameter = byKey.get(key) ?? null
        if (!parameter) return { key, parameter, value, current: undefined, status: 'missing' }
        const current = effectiveValue(deviceId, device, key) ?? getParameterDefault(parameter)
        const status: DiffStatus = isConnectionParameter(parameter)
            ? 'connection'
            : validateValue(parameter, value)
              ? 'invalid'
              : current !== undefined && valuesEqual(parameter, value, current)
                ? 'same'
                : 'change'
        return { key, parameter, value, current, status }
    })
}

export function countRows(rows: DiffRow[]): Record<DiffStatus, number> {
    const c: Record<DiffStatus, number> = { change: 0, same: 0, missing: 0, invalid: 0, connection: 0 }
    for (const r of rows) c[r.status]++
    return c
}

/** Сервер отказал: шаблон с таким именем уже есть. */
export function isTemplateNameTaken(e: unknown): boolean {
    return e instanceof ApiClientError && e.code === 'conflict' && e.params.reason === 'template-exists'
}
