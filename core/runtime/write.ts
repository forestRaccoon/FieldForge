import {
    AppError,
    CONNECTION_ROLE_TARGET,
    getVariantResolution,
    hasFamilyAddress,
    isWritable,
    type ErrorPayload,
    type ParameterValue,
    type ProfileParameter,
} from '@core/models'
import type { WriteItem } from '@core/protocols'
import { validateValue } from '@core/values'
import type { DeviceRuntime } from './DeviceRuntime'

export interface PreparedWrites {
    /** В порядке записи. */
    items: WriteItem[]
    errors: Record<string, ErrorPayload>
}

/** 0 — обычные; 1 — настройки шины; 2 — адрес устройства (после него старый адрес не ответит). */
function writeRank(p: ProfileParameter): number {
    if (p.linkValues) return 1
    if (!p.connectionRole) return 0
    return CONNECTION_ROLE_TARGET[p.connectionRole] === 'link' ? 1 : 2
}

/**
 * Проверки до обмена: параметр есть, записываем, есть адрес протокола, значение допустимо,
 * editMode "stop" — только в останове (при неизвестном статусе — только с force).
 * Если в профиле нет status, состояние узнать нельзя, и editMode не проверяется.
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

        // Масштаб зависит от параметра, который не удалось прочитать: запись могла бы ошибиться в 10–100 раз
        // (варианты только с заводским значением или единицей запись не блокируют)
        const missing = getVariantResolution(p)?.missing ?? []
        const scaleVaries = p.valueType === 'numeric' && p.variants?.some((v) => v.scale !== undefined)
        if (missing.length > 0 && scaleVaries) {
            errors[key] = new AppError('write-forbidden', `Масштаб параметра ${key} не определён: не прочитан ${missing.join(', ')}`, {
                key,
                reason: 'scale-unknown',
                sources: missing.join(', '),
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

    // Сортировка устойчивая: внутри группы порядок как прислал клиент
    items.sort((a, b) => writeRank(a.parameter) - writeRank(b.parameter))
    return { items, errors }
}