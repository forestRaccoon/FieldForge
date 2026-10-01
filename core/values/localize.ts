import type { Locale, Localized } from '@core/models'

export function localize(text: Localized, locale: Locale): string {
    return text[locale] || text.en
}

export function localizeOptional(text: Localized | undefined, locale: Locale): string | undefined {
    return text ? localize(text, locale) : undefined
}