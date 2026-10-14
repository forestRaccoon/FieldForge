'use client'

import { useCallback } from 'react'
import { toast } from 'sonner'
import { useTranslation } from '@/messages'
import { describeError, describeErrorDetail, isSilentError } from '@lib/i18n/errors'

/** Ошибка → текст на языке интерфейса. */
export function useErrorMessage() {
    const { t } = useTranslation()
    return useCallback((e: unknown) => describeError(e, t), [t])
}

/**
 * Показ ошибки уведомлением: заголовок — понятный текст, вторая строка — детали.
 * С title: заголовок — title, вторая строка — текст ошибки. Отмена запроса не показывается.
 */
export function useErrorToast() {
    const { t } = useTranslation()
    return useCallback(
        (e: unknown, title?: string) => {
            if (isSilentError(e)) return
            const text = describeError(e, t)
            const detail = describeErrorDetail(e)
            if (title) toast.error(title, { description: detail ? `${text}\n${detail}` : text })
            else toast.error(text, detail ? { description: detail } : undefined)
        },
        [t]
    )
}