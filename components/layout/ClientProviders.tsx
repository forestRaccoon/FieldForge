'use client'

import { useEffect } from 'react'
import { Toaster } from 'sonner'
import type { Locale } from '@core/models'
import { LocaleContext } from '@lib/stores/locale.store'
import { useUIStore } from '@lib/stores/ui.store'
import { ConfirmHost } from '@components/ui/confirm-dialog'

interface ClientProvidersProps {
    /** Язык из cookie, прочитанной на сервере. */
    locale: Locale
    children: React.ReactNode
}

export function ClientProviders({ locale, children }: ClientProvidersProps) {
    // Настройки интерфейса из localStorage — после первой отрисовки, без ошибки гидрации
    useEffect(() => {
        void useUIStore.persist.rehydrate()
    }, [])

    // Язык из cookie — через контекст: сервер и первый кадр в браузере сразу на нужном языке
    return (
        <LocaleContext.Provider value={locale}>
            {children}
            <ConfirmHost />
            <Toaster
                position="bottom-right"
                richColors
                closeButton
                theme="dark"
                toastOptions={{ classNames: { description: 'whitespace-pre-line' } }}
            />
        </LocaleContext.Provider>
    )
}