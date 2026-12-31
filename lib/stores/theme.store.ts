import { createContext, useContext } from 'react'
import { create } from 'zustand'
import { DEFAULT_THEME, THEME_COOKIE, type Theme } from '@lib/theme'

/** Тема из cookie, прочитанной на сервере (задаёт ClientProviders) — как LocaleContext. */
export const ThemeContext = createContext<Theme>(DEFAULT_THEME)

const DARK_QUERY = '(prefers-color-scheme: dark)'

/** Класс dark на <html>: tailwind (darkMode: 'class') и токены в globals.css переключаются по нему. */
export function applyThemeClass(theme: Theme): void {
    const dark = theme === 'dark' || (theme === 'system' && window.matchMedia(DARK_QUERY).matches)
    document.documentElement.classList.toggle('dark', dark)
}

/** «Как в системе»: смена темы Windows на ходу переключает и приложение. Возвращает отписку. */
export function followSystemTheme(): () => void {
    const media = window.matchMedia(DARK_QUERY)
    const onChange = () => applyThemeClass('system')
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
}

interface ThemeState {
    /** Выбранная в этой вкладке тема; null — тема из cookie (ThemeContext). */
    theme: Theme | null
    setTheme: (theme: Theme) => void
}

export const useThemeStore = create<ThemeState>((set) => ({
    theme: null,
    setTheme: (theme) => {
        document.cookie = `${THEME_COOKIE}=${theme}; path=/; max-age=31536000; samesite=lax`
        applyThemeClass(theme)
        set({ theme })
    },
}))

export function useTheme(): { theme: Theme; setTheme: (theme: Theme) => void } {
    const fromCookie = useContext(ThemeContext)
    const theme = useThemeStore((s) => s.theme) ?? fromCookie
    return { theme, setTheme: useThemeStore.getState().setTheme }
}
