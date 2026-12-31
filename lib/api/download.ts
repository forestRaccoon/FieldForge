import type { ErrorPayload } from '@core/models'
import { ApiClientError } from './client'

function parseFileName(header: string | null): string | null {
    if (!header) return null
    const star = /filename\*=UTF-8''([^;]+)/i.exec(header)
    if (star) {
        try {
            return decodeURIComponent(star[1])
        } catch {
            // ниже — обычное имя
        }
    }
    return /filename="([^"]+)"/i.exec(header)?.[1] ?? null
}

/**
 * Скачивание файла с проверкой ошибок: если сервер ответил ошибкой,
 * пользователь увидит понятное сообщение, а не скачанный JSON с ошибкой.
 */
export async function downloadFile(url: string, fallbackName: string): Promise<void> {
    let response: Response
    try {
        response = await fetch(url, { cache: 'no-store' })
    } catch {
        throw new ApiClientError('network', 'Сервер недоступен', 0)
    }

    if (!response.ok) {
        let error: ErrorPayload | undefined
        try {
            error = ((await response.json()) as { error?: ErrorPayload }).error
        } catch {
            // ниже
        }
        if (error) throw new ApiClientError(error.code, error.message, response.status, error.params ?? {}, error.details)
        throw new ApiClientError('invalid-response', `Ошибка скачивания (${response.status})`, response.status)
    }

    saveBlob(await response.blob(), parseFileName(response.headers.get('content-disposition')) ?? fallbackName)
}

/** Отдать файл пользователю: браузер — в «Загрузки», приложение — окно «Сохранить как». */
export function saveBlob(blob: Blob, fileName: string): void {
    const href = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = href
    a.download = fileName
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(href), 1000)
}