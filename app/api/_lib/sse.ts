export type SseSend = (data: unknown) => void

const HEARTBEAT_MS = 15_000

/**
 * Поток Server-Sent Events. setup возвращает функцию очистки,
 * она вызывается при отключении клиента или вызове close.
 */
export function sseResponse(
    request: Request,
    setup: (send: SseSend, close: () => void) => (() => void) | void
): Response {
    const encoder = new TextEncoder()
    let controllerRef: ReadableStreamDefaultController<Uint8Array> | null = null
    let heartbeat: ReturnType<typeof setInterval> | null = null
    let cleanup: (() => void) | void = undefined
    let closed = false

    const finish = () => {
        if (closed) return
        closed = true
        if (heartbeat) clearInterval(heartbeat)
        request.signal.removeEventListener('abort', finish)
        try {
            cleanup?.()
        } catch {
            // ignore
        }
        try {
            controllerRef?.close()
        } catch {
            // уже закрыт
        }
    }

    const stream = new ReadableStream<Uint8Array>({
        start(controller) {
            controllerRef = controller
            const write = (text: string) => {
                if (closed) return
                try {
                    controller.enqueue(encoder.encode(text))
                } catch {
                    finish()
                }
            }

            if (request.signal.aborted) {
                finish()
                return
            }
            request.signal.addEventListener('abort', finish, { once: true })
            write('retry: 3000\n\n')
            heartbeat = setInterval(() => write(': ping\n\n'), HEARTBEAT_MS)

            cleanup = setup((data) => write(`data: ${JSON.stringify(data)}\n\n`), finish)
            // setup мог вызвать close синхронно — тогда очистка ещё не была назначена
            if (closed) cleanup?.()
        },
        cancel() {
            finish()
        },
    })

    return new Response(stream, {
        headers: {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-transform',
            Connection: 'keep-alive',
            'X-Accel-Buffering': 'no',
        },
    })
}