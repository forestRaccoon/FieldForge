import {
    AppError,
    hasFamilyAddress,
    isWritable,
    type ErrorPayload,
    type ParameterValue,
} from '@core/models'
import type { WriteItem } from '@core/protocols'
import { validateValue } from '@core/values'
import type { DeviceRuntime } from './DeviceRuntime'

export interface PreparedWrites {
    items: WriteItem[]
    errors: Record<string, ErrorPayload>
}

/**
 * Проверки до обмена: параметр есть, записываем, есть адрес протокола, значение допустимо,
 * editMode "stop" — только в останове. При неизвестном статусе — только с force.
 * Если в профиле нет status, состояние узнать нельзя, и проверка editMode не выполняется.
 */
export function prepareWrites(
    device: DeviceRuntime,
    values: Record<string, ParameterValue>,
    force: boolean
): PreparedWrites {
    const items: WriteItem[] = []
    const errors: Record<string, ErrorPayload> = {}
    const { hasStatus } = device.getState()

    for (const [key, value] of Object.entries(values)) {
        const p = device.getParameter(key)
        if (!p) {
            errors[key] = new AppError('not-found', `Параметр ${key} не найден в профиле`, { key }).toPayload()
            continue
        }
        if (!isWritable(p)) {
            errors[key] = new AppError('write-forbidden', `Параметр ${key} только для чтения`, {
                key,
                reason: 'read-only',
            }).toPayload()
            continue
        }
        if (!hasFamilyAddress(p, device.family)) {
            errors[key] = new AppError('write-forbidden', `У параметра ${key} нет адреса для этого протокола`, {
                key,
                reason: 'no-address',
            }).toPayload()
            continue
        }

        const issue = validateValue(p, value)
        if (issue) {
            errors[key] = new AppError('value-invalid', `Недопустимое значение параметра ${key}`, {
                key,
                reason: issue.code,
                ...issue.params,
            }).toPayload()
            continue
        }

        if (p.editMode === 'stop' && hasStatus) {
            if (device.run === 'running') {
                errors[key] = new AppError('write-requires-stop', `Параметр ${key} меняется только в останове`, {
                    key,
                    state: 'running',
                }).toPayload()
                continue
            }
            if (device.run === 'unknown' && !force) {
                errors[key] = new AppError(
                    'write-requires-stop',
                    `Состояние привода неизвестно: параметр ${key} меняется только в останове`,
                    { key, state: 'unknown' }
                ).toPayload()
                continue
            }
        }

        items.push({ parameter: p, value })
    }

    return { items, errors }
}