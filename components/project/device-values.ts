import type { ParameterValue, Profile, ProjectDevice } from '@core/models'
import { isDefaultValue } from '@core/values'
import { ApiClientError } from '@lib/api'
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
        if (p.connectionRole) continue // адрес связи у каждого устройства свой
        const value = effectiveValue(device.id, device, p.key)
        if (value !== undefined && !isDefaultValue(p, value)) out[p.key] = value
    }
    return out
}

/** Сервер отказал: шаблон с таким именем уже есть. */
export function isTemplateNameTaken(e: unknown): boolean {
    return e instanceof ApiClientError && e.code === 'conflict' && e.params.reason === 'template-exists'
}
