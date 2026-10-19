import { getEnumLabel, type Locale, type ProfileParameter, type ParameterValue } from '@core/models'
import { localize, localizeOptional } from './localize'
import { getDisplayDecimals, canonicalizeNumber } from './precision'
import { asSingleDigitEnum, formatDigits } from './digits'

export interface FormattedValue {
    text: string
    /** false — enum-значение не описано в профиле (UI покажет «неизвестное значение»). */
    known: boolean
}

export function formatValue(p: ProfileParameter, value: ParameterValue, locale: Locale): FormattedValue {
    switch (p.valueType) {
        case 'enum': {
            if (typeof value !== 'number') return { text: String(value), known: false }
            const label = getEnumLabel(p, value)
            return label ? { text: localize(label, locale), known: true } : { text: String(value), known: false }
        }

        case 'numeric': {
            if (typeof value !== 'number') return { text: String(value), known: false }
            const d = getDisplayDecimals(p)
            const text = d !== null ? value.toFixed(d) : String(canonicalizeNumber(p, value))
            return { text, known: true }
        }

        case 'digits': {
            const single = asSingleDigitEnum(p)
            if (single) return formatValue(single, value, locale)
            return {
                text: typeof value === 'number' ? formatDigits(p, value) : String(value),
                known: true,
            }
        }

        case 'text':
        case 'bytes':
            return { text: String(value), known: true }
    }
}

/** Значение для поля ввода при начале редактирования (без единиц, без подписей enum). */
export function formatForInput(p: ProfileParameter, value: ParameterValue): string {
    if (p.valueType === 'numeric' && typeof value === 'number') {
        const d = getDisplayDecimals(p)
        return d !== null ? value.toFixed(d) : String(value)
    }
    if (p.valueType === 'digits' && typeof value === 'number') {
        return formatDigits(p, value)
    }
    return String(value)
}

export function getUnit(p: ProfileParameter, locale: Locale): string | undefined {
    return p.valueType === 'numeric' ? localizeOptional(p.unit, locale) : undefined
}