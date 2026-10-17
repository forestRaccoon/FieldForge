import { useCallback, useContext } from 'react'
import type { Locale } from '@core/models'
import { LocaleContext, useLocaleStore } from '@lib/stores/locale.store'
import { ru } from './ru'
import { en } from './en'

// =============================================================================
// ТИПЫ
// =============================================================================

export type TranslationKey = keyof typeof ru
export type TranslationParams = Record<string, string | number>

/** Базовый ключ формы множественного числа: 'count.devices' для 'count.devices_one' и т. д. */
export type PluralKey = {
    [K in TranslationKey]: K extends `${infer B}_other` ? B : never
}[TranslationKey]

export type Translate = (key: TranslationKey, params?: TranslationParams) => string
export type TranslatePlural = (base: PluralKey, count: number, params?: TranslationParams) => string

export type { Locale }

// =============================================================================
// СЛОВАРИ
// =============================================================================

const dictionaries: Record<Locale, Partial<Record<TranslationKey, string>>> = { ru, en }

const pluralRules: Record<Locale, Intl.PluralRules> = {
    ru: new Intl.PluralRules('ru'),
    en: new Intl.PluralRules('en'),
}

/** Подставляет {name}; неизвестные плейсхолдеры оставляет как есть. */
function interpolate(text: string, params?: TranslationParams): string {
    if (!params) return text
    return text.replace(/\{(\w+)\}/g, (match, name: string) =>
        Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match
    )
}

export function hasTranslation(key: string): key is TranslationKey {
    return Object.prototype.hasOwnProperty.call(ru, key)
}

export function translate(locale: Locale, key: TranslationKey, params?: TranslationParams): string {
    const text = dictionaries[locale][key] ?? ru[key] ?? key
    return interpolate(text, params)
}

/** Форма слова по числу: 1 устройство, 3 устройства, 5 устройств. {count} подставляется автоматически. */
export function translatePlural(locale: Locale, base: PluralKey, count: number, params?: TranslationParams): string {
    const category = pluralRules[locale].select(count)
    const dict = dictionaries[locale]
    const key = `${base}_${category}` as TranslationKey
    const fallback = `${base}_other` as TranslationKey
    const text = dict[key] ?? dict[fallback] ?? ru[fallback] ?? base
    return interpolate(text, { count, ...params })
}

// =============================================================================
// ХУК
// =============================================================================

/** t и tp стабильны, пока не сменился язык. */
export function useTranslation() {
    const fromCookie = useContext(LocaleContext)
    const locale = useLocaleStore((s) => s.locale) ?? fromCookie
    const t = useCallback<Translate>((key, params) => translate(locale, key, params), [locale])
    const tp = useCallback<TranslatePlural>((base, count, params) => translatePlural(locale, base, count, params), [locale])
    return { t, tp, locale }
}