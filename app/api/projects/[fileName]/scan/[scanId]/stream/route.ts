import { NextResponse } from 'next/server'
import { scanRegistry } from '@/app/api/_lib/scanRegistry'

// =============================================================================
// GET — SSE-стрим прогресса
// =============================================================================

export async function GET(
    request: Request,
    { params }: { params: Promise<{ scanId: string }> }
): Promise<NextResponse | Response> {
    const { scanId } = await params

    const scan = scanRegistry.get(scanId)
    if (!scan) {
        return NextResponse.json(
            { ok: false, error: { type: 'scan-not-found', message: 'Скан не найден' } },
            { status: 404 }
        )
    }

    const encoder = new TextEncoder()

    const stream = new ReadableStream({
        start(controller) {
            const send = (data: unknown) => {
                try {
                    controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`))
                } catch {
                    // Клиент отключился
                }
            }

            // Отправляем heartbeat каждые 15 секунд, чтобы соединение не рвалось
            const heartbeat = setInterval(() => {
                try {
                    controller.enqueue(encoder.encode(`: heartbeat\n\n`))
                } catch {
                    // Клиент отключился
                }
            }, 15_000)

            // Подписываемся на события скана
            const unsubscribe = scanRegistry.subscribe(scanId, (event) => {
                send(event)

                if (event.type === 'done' || event.type === 'error' || event.type === 'cancelled') {
                    clearInterval(heartbeat)
                    unsubscribe()
                    try {
                        controller.close()
                    } catch {
                        // уже закрыт
                    }
                }
            })

            // Обработка отключения клиента
            request.signal.addEventListener('abort', () => {
                clearInterval(heartbeat)
                unsubscribe()
                try {
                    controller.close()
                } catch {
                    // уже закрыт
                }
            })
        },
    })

    return new Response(stream, {
        headers: {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache, no-transform',
            Connection: 'keep-alive',
            'X-Accel-Buffering': 'no',
        },
    })
}