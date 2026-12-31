'use client'

import { useEffect } from 'react'
import { Toaster } from 'sonner'
import type { Locale } from '@core/models'
import type { Theme } from '@lib/theme'
import { LocaleContext } from '@lib/stores/locale.store'
import { ThemeContext, followSystemTheme, useThemeStore } from '@lib/stores/theme.store'
import { useUIStore } from '@lib/stores/ui.store'
import { ConfirmHost } from '@components/ui/confirm-dialog'

interface ClientProvidersProps {
    /** Язык и тема из cookie, прочитанной на сервере. */
    locale: Locale
    theme: Theme
    children: React.ReactNode
}

export function ClientProviders({ locale, theme: fromCookie, children }: ClientProvidersProps) {
    const theme = useThemeStore((s) => s.theme) ?? fromCookie

    // Настройки интерфейса из localStorage — после первой отрисовки, без ошибки гидрации
    useEffect(() => {
        void useUIStore.persist.rehydrate()
    }, [])

    useEffect(() => (theme === 'system' ? followSystemTheme() : undefined), [theme])

    // Язык и тема из cookie — через контекст: сервер и первый кадр в браузере сразу такие, как нужно
    return (
        <LocaleContext.Provider value={locale}>
            <ThemeContext.Provider value={fromCookie}>
                {children}
                <ConfirmHost />
                <Toaster
                    position="bottom-right"
                    richColors
                    closeButton
                    theme={theme}
                    toastOptions={{ classNames: { description: 'whitespace-pre-line' } }}
                />
            </ThemeContext.Provider>
        </LocaleContext.Provider>
    )
}
