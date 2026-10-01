import { LOCALES, type Locale } from '@core/models'

/** Язык хранится в cookie: сервер рендерит страницу сразу на нужном языке, без мигания. */
export const LOCALE_COOKIE = 'ff-locale'
export const DEFAULT_LOCALE: Locale = 'ru'

export function parseLocale(value: string | null | undefined): Locale {
    return (LOCALES as readonly string[]).includes(value ?? '') ? (value as Locale) : DEFAULT_LOCALE
}