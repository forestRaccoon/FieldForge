'use client'

import { useCallback } from 'react'
import { ApiClientError, getErrorTranslationKey } from '@lib/api'
import { useTranslation } from '@/messages'

/**
 * Хук для перевода ошибок API.
 * Возвращает функцию, которая принимает unknown (любая ошибка) и возвращает строку на текущем языке.
 *
 * Логика:
 *   1. Если это ApiClientError и его тип известен — берём перевод по ключу.
 *   2. Иначе — используем message из ошибки (может быть на русском, но это
 *      технические детали от бэкенда, их перевод не всегда возможен).
 *   3. Если совсем ничего — общий текст "Неизвестная ошибка".
 */
export function useErrorMessage() {
    const { t } = useTranslation()

    return useCallback(
        (error: unknown): string => {
            if (error instanceof ApiClientError) {
                const key = getErrorTranslationKey(error)
                if (key) return t(key)
                return error.message
            }

            if (error instanceof Error) {
                return error.message
            }

            return t('error.unknown')
        },
        [t]
    )
}