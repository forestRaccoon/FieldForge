import { AppError } from '@core/models'
import { projectRuntime, toErrorPayload, type ScanStreamEvent } from '@core/runtime'
import { readJson, withErrorHandling } from '@/app/api/_lib/respond'
import { checkProject } from '@/app/api/_lib/runtime'
import { sseResponse } from '@/app/api/_lib/sse'

export const dynamic = 'force-dynamic'

/**
 * Ответ — поток событий ScanStreamEvent. Отмена — закрыть запрос (AbortController на клиенте).
 * Ошибки до старта (нет связи, сканирование уже идёт, неверные параметры) — обычным JSON.
 */
export async function POST(request: Request) {
    return withErrorHandling(async () => {
        const snapshot = checkProject(request)
        const body = await readJson(request)
        // Схема параметров своя у каждого протокола — проверяет драйвер
        projectRuntime.validateScanRequest(body)
        if (!snapshot.connection.enabled) throw new AppError('not-connected', 'Связь с оборудованием отключена')
        if (snapshot.scanning) throw new AppError('scan-in-progress', 'Сканирование уже идёт')

        const controller = new AbortController()

        return sseResponse(request, (rawSend, close) => {
            const send = (event: ScanStreamEvent) => rawSend(event)
            void projectRuntime
                .scan(body, controller.signal, {
                    onProgress: (progress) => send({ type: 'progress', progress }),
                    onFound: (item) => send({ type: 'found', item }),
                })
                .then((items) => send({ type: 'done', items, cancelled: controller.signal.aborted }))
                .catch((e) => send({ type: 'error', error: toErrorPayload(e) }))
                .finally(close)
            return () => controller.abort()
        })
    })
}