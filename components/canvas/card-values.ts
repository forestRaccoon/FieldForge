import {
    CARD_FAVORITES,
    buildParameterIndex,
    getParameterDefault,
    resolveParameter,
    type Locale,
    type ParameterEntry,
    type ParameterValue,
    type Profile,
    type ProjectDevice,
} from '@core/models'
import type { LiveValue } from '@core/runtime/types'
import { formatValue, getUnit, localize } from '@core/values'

/** Откуда значение на карточке: правка (ещё не записана), с устройства, из проекта, по умолчанию, нет значения. */
export type CardTone = 'edit' | 'live' | 'project' | 'default' | 'none'

export interface CardRow {
    key: string
    /** Название без кода в скобках: «Выходная частота», а не «Выходная частота (P17.01)». */
    label: string
    name: string
    text: string
    tone: CardTone
    /** Число — моноширинным, подпись варианта («Работает») — обычным шрифтом. */
    mono: boolean
}

const indexes = new WeakMap<Profile, Map<string, ParameterEntry>>()

function indexOf(profile: Profile): Map<string, ParameterEntry> {
    let index = indexes.get(profile)
    if (!index) {
        index = buildParameterIndex(profile)
        indexes.set(profile, index)
    }
    return index
}

/**
 * Избранное на карточке устройства — первые CARD_FAVORITES параметров. Значение: правка → прочитанное (только пока
 * устройство отвечает: старое число не должно выглядеть живым) → сохранённое в проекте → по умолчанию. Проект и
 * значение по умолчанию есть только у настроек; мониторинг без связи — «—».
 */
export function getCardRows(
    profile: Profile,
    device: Pick<ProjectDevice, 'favorites' | 'values'>,
    live: Record<string, LiveValue> | undefined,
    edits: Record<string, ParameterValue> | undefined,
    online: boolean,
    locale: Locale
): CardRow[] {
    const index = indexOf(profile)
    const sourceOf = (key: string) => {
        const v = live?.[key]?.value ?? device.values[key]
        return typeof v === 'number' ? v : undefined
    }
    return device.favorites.slice(0, CARD_FAVORITES).flatMap((key) => {
        const entry = index.get(key)
        if (!entry) return []
        const p = resolveParameter(entry.parameter, sourceOf)
        const setting = entry.section === 'configuration'
        const candidates: [ParameterValue | undefined, CardTone][] = [
            [edits?.[key], 'edit'],
            [online ? live?.[key]?.value : undefined, 'live'],
            [setting ? device.values[key] : undefined, 'project'],
            [setting ? getParameterDefault(p) : undefined, 'default'],
        ]
        const [value, tone] = candidates.find(([v]) => v !== undefined) ?? [undefined, 'none' as const]
        const unit = getUnit(p, locale)
        const name = localize(p.name, locale)
        return [
            {
                key,
                label: name.replace(/\s*\([^()]*\)\s*$/, '') || name,
                name,
                text: value === undefined ? '—' : `${formatValue(p, value, locale).text}${unit ? ` ${unit}` : ''}`,
                tone,
                mono: p.valueType === 'numeric' || p.valueType === 'digits',
            },
        ]
    })
}
