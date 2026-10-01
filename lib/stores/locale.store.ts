import { create } from 'zustand'
import type { Locale } from '@core/models'
import { DEFAULT_LOCALE, LOCALE_COOKIE } from '@lib/i18n/locale'

interface LocaleState {
    locale: Locale
    setLocale: (locale: Locale) => void
}

/** Начальное значение задаёт ClientProviders из cookie, прочитанной на сервере. */
export const useLocaleStore = create<LocaleState>((set) => ({
    locale: DEFAULT_LOCALE,
    setLocale: (locale) => {
        document.cookie = `${LOCALE_COOKIE}=${locale}; path=/; max-age=31536000; samesite=lax`
        document.documentElement.lang = locale
        set({ locale })
    },
}))