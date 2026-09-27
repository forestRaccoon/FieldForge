import { useCallback } from 'react'
import { useLocaleStore, type Locale } from '@lib/stores'
import { ru, type TranslationKey } from './ru'
import { en } from './en'

// =============================================================================
// СЛОВАРИ
// =============================================================================

const dictionaries: Record<Locale, Record<TranslationKey, string>> = {
    ru,
    en,
}

// =============================================================================
// ХУК
// =============================================================================

/**
 * Возвращает функцию перевода `t(key, params?)`.
 * `t` мемоизирована через useCallback — стабильна между рендерами,
 * пока не изменится локаль. Это позволяет использовать её в зависимостях
 * useEffect без риска бесконечных перезапусков.
 */
export function useTranslation() {
    const locale = useLocaleStore((s) => s.locale)

    const t = useCallback(
        (key: TranslationKey, params?: Record<string, string | number>): string => {
            const dict = dictionaries[locale]
            let text: string = dict[key] ?? key

            if (params) {
                for (const [k, v] of Object.entries(params)) {
                    text = text.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v))
                }
            }

            return text
        },
        [locale]
    )

    return { t, locale }
}

export type { TranslationKey, Locale }