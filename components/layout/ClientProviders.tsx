'use client'

import { useEffect, useRef } from 'react'
import { Toaster } from 'sonner'
import type { Locale } from '@core/models'
import { useLocaleStore } from '@lib/stores/locale.store'
import { useUIStore } from '@lib/stores/ui.store'
import { ConfirmHost } from '@components/ui/confirm-dialog'

interface ClientProvidersProps {
    /** Язык из cookie, прочитанной на сервере. */
    locale: Locale
    children: React.ReactNode
}

export function ClientProviders({ locale, children }: ClientProvidersProps) {
    // Язык задаётся до отрисовки дочерних компонентов: первый кадр уже на нужном языке
    const initialized = useRef(false)
    if (!initialized.current) {
        initialized.current = true
        if (useLocaleStore.getState().locale !== locale) useLocaleStore.setState({ locale })
    }

    // Настройки интерфейса из localStorage — после первой отрисовки, без ошибки гидрации
    useEffect(() => {
        void useUIStore.persist.rehydrate()
    }, [])

    return (
        <>
            {children}
            <ConfirmHost />
            <Toaster
                position="bottom-right"
                richColors
                closeButton
                theme="dark"
                toastOptions={{ classNames: { description: 'whitespace-pre-line' } }}
            />
        </>
    )
}