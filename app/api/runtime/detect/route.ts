import { z } from 'zod'
import { toErrorPayload, type DetectStreamEvent } from '@core/runtime'
import { readJson, uuidParam, withErrorHandling } from '@/app/api/_lib/respond'
import { runtimeOf } from '@/app/api/_lib/runtime'
import { sseResponse } from '@/app/api/_lib/sse'

export const dynamic = 'force-dynamic'

const BodySchema = z.object({ port: z.string().trim().min(1).max(200) }).strict()

/**
 * ?environmentId= — линия Modbus RTU; { port } — COM-порт из формы настроек.
 * Ответ — поток DetectStreamEvent; отмена — закрыть запрос. Ошибки до старта — обычным JSON.
 */
export async function POST(request: Request) {
    return withErrorHandling(async () => {
        const runtime = runtimeOf(request)
        const environmentId = uuidParam(new URL(request.url).searchParams.get('environmentId') ?? '', 'environmentId')
        const { port } = BodySchema.parse(await readJson(request))
        const controller = new AbortController()

        return sseResponse(request, (rawSend, close) => {
            const send = (event: DetectStreamEvent) => rawSend(event)
            void runtime
                .detectSerialFormat(environmentId, port, controller.signal, (attempt) => send({ type: 'attempt', attempt }))
                .then((result) => send({ type: 'done', result, cancelled: controller.signal.aborted }))
                .catch((e) => send({ type: 'error', error: toErrorPayload(e) }))
                .finally(close)
            return () => controller.abort()
        })
    })
}
