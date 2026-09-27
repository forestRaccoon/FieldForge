import { NextResponse } from 'next/server'
import { sessionRegistry } from '@/app/api/_lib/sessionRegistry'

export async function GET(
    request: Request,
    { params }: { params: Promise<{ fileName: string }> }
): Promise<NextResponse | Response> {
    const { fileName } = await params
    const decoded = decodeURIComponent(fileName)

    const manager = sessionRegistry.get(decoded)
    if (!manager) {
        return NextResponse.json(
            {
                ok: false,
                error: {
                    type: 'session-not-open',
                    message: `Сессия проекта не открыта: ${decoded}`,
                },
            },
            { status: 409 }
        )
    }

    const encoder = new TextEncoder()

    const stream = new ReadableStream({
        start(controller) {
            const send = (data: unknown) => {
                try {
                    controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`))
                } catch {
                    // клиент отключился
                }
            }

            // Отправляем текущее состояние всех устройств сразу при подключении
            const initial = manager.getAllStatuses()
            for (const { deviceId, status } of initial) {
                send({
                    type: 'status',
                    deviceId,
                    status: {
                        state: status.state,
                        lastReadAt: status.lastReadAt,
                        consecutiveFailures: status.consecutiveFailures,
                        lastError: status.lastError,
                    },
                })
            }

            // Heartbeat, чтобы прокси не рвали соединение
            const heartbeat = setInterval(() => {
                try {
                    controller.enqueue(encoder.encode(`: heartbeat\n\n`))
                } catch {
                    // клиент отключился
                }
            }, 15_000)

            // Подписка на изменения
            const unsubscribe = manager.subscribeToStatuses((deviceId, status) => {
                send({
                    type: 'status',
                    deviceId,
                    status: {
                        state: status.state,
                        lastReadAt: status.lastReadAt,
                        consecutiveFailures: status.consecutiveFailures,
                        lastError: status.lastError,
                    },
                })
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