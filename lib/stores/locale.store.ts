import { createContext } from 'react'
import { create } from 'zustand'
import type { Locale } from '@core/models'
import { DEFAULT_LOCALE, LOCALE_COOKIE } from '@lib/i18n/locale'

/**
 * Язык из cookie, прочитанной на сервере (задаёт ClientProviders). Через контекст, а не стор:
 * на сервере стор общий для всех запросов, а zustand отрисовывает его начальное состояние.
 */
export const LocaleContext = createContext<Locale>(DEFAULT_LOCALE)

interface LocaleState {
    /** Выбранный в этой вкладке язык; null — язык из cookie (LocaleContext). */
    locale: Locale | null
    setLocale: (locale: Locale) => void
}

export const useLocaleStore = create<LocaleState>((set) => ({
    locale: null,
    setLocale: (locale) => {
        document.cookie = `${LOCALE_COOKIE}=${locale}; path=/; max-age=31536000; samesite=lax`
        document.documentElement.lang = locale
        set({ locale })
    },
}))
