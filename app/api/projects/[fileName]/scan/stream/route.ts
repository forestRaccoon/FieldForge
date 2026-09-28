import { sessionRegistry } from '@/app/api/_lib/sessionRegistry'
import { RtuScanner, TcpScanner } from '@core/scanner'
import { createLogger } from '@core/utils/logger'

const log = createLogger('ScanStream')

// =============================================================================
// СХЕМА ВХОДЯЩЕГО ЗАПРОСА
// =============================================================================

interface ScanRequestBody {
    // Для RTU
    slaveIdRange?: [number, number]
    retries?: number

    // Для TCP — обязательные поля
    network?: string
    port?: number
    unitId?: number

    // Общие
    timeout?: number
    concurrency?: number
}

// =============================================================================
// POST — сканирование с потоковой отдачей прогресса
// =============================================================================

export async function POST(
    request: Request,
    { params }: { params: Promise<{ fileName: string }> }
): Promise<Response> {
    const { fileName } = await params
    const decoded = decodeURIComponent(fileName)

    const manager = sessionRegistry.get(decoded)
    if (!manager) {
        return jsonError('session-not-open', `Сессия проекта не открыта: ${decoded}`, 409)
    }

    const project = manager.getProject()
    if (!project) {
        return jsonError('session-not-open', 'Проект не открыт', 409)
    }

    // Разбираем тело
    let body: ScanRequestBody = {}
    try {
        body = await request.json()
    } catch {
        // пустое тело — используем то, что есть в проекте
    }

    // ===========================================================================
    // СОЗДАЁМ СКАНЕР ПОД ТИП ОКРУЖЕНИЯ
    // ===========================================================================

    let scanner: RtuScanner | TcpScanner
    let scannerKind: 'rtu' | 'tcp'

    if (project.environment.type === 'rtu') {
        const transport = manager.getTransport()
        if (!transport) {
            return jsonError('transport-not-open', 'Транспорт RTU не открыт', 409)
        }

        const rtuEnv = project.environment.rtu
        const scanSettings = rtuEnv.scan ?? { timeout: 500, retries: 0 }

        scanner = new RtuScanner(transport, {
            slaveIdRange: body.slaveIdRange,
            timeout: body.timeout ?? scanSettings.timeout,
            retries: body.retries ?? scanSettings.retries,
            protocol: 'rtu',
        })
        scannerKind = 'rtu'

        log.info(
            `Старт RTU-скана: slaveId=${body.slaveIdRange?.join('–') ?? '1–247'}`
        )
    } else {
        // TCP — параметры берём из тела запроса, fallback на проект
        const tcpEnv = project.environment.tcp
        const scanSettings = tcpEnv.scan ?? { timeout: 1500, concurrency: 10 }

        const network = body.network ?? tcpEnv.network
        const port = body.port ?? tcpEnv.port
        const unitId = body.unitId ?? tcpEnv.unitId
        const timeout = body.timeout ?? scanSettings.timeout
        const concurrency = body.concurrency ?? scanSettings.concurrency

        log.info(
            `Старт TCP-скана: network=${network}, port=${port}, unitId=${unitId}, timeout=${timeout} мс, concurrency=${concurrency}`
        )

        scanner = new TcpScanner({
            network,
            port,
            unitId,
            timeout,
            concurrency,
        })
        scannerKind = 'tcp'
    }

    // ===========================================================================
    // ОТМЕНА ЧЕРЕЗ ABORT SIGNAL
    // ===========================================================================

    let cancelled = false
    request.signal.addEventListener('abort', () => {
        cancelled = true
        scanner.cancel()
        log.info(`Скан ${scannerKind} отменён по запросу клиента`)
    })

    // ===========================================================================
    // SSE-ПОТОК
    // ===========================================================================

    const encoder = new TextEncoder()

    const stream = new ReadableStream({
        async start(controller) {
            const send = (event: unknown): void => {
                if (cancelled) return
                try {
                    controller.enqueue(
                        encoder.encode(`data: ${JSON.stringify(event)}\n\n`)
                    )
                } catch {
                    // клиент отключился
                }
            }

            try {
                const devices = await scanner.scan({
                    onProgress: (progress) => {
                        send({ type: 'progress', data: progress })
                    },
                    onFound: (device) => {
                        send({ type: 'found', data: device })
                    },
                })

                if (cancelled) {
                    send({ type: 'cancelled', data: {} })
                } else {
                    send({ type: 'done', data: { devices } })
                    log.info(`Скан ${scannerKind} завершён: найдено ${devices.length}`)
                }
            } catch (e) {
                const message = (e as Error).message
                log.error(`Ошибка скана ${scannerKind}: ${message}`)
                send({ type: 'error', data: { message } })
            } finally {
                try {
                    controller.close()
                } catch {
                    // уже закрыт
                }
            }
        },

        cancel() {
            cancelled = true
            scanner.cancel()
            log.info(`Соединение закрыто, скан ${scannerKind} остановлен`)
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

// =============================================================================
// УТИЛИТА
// =============================================================================

function jsonError(type: string, message: string, status: number): Response {
    return new Response(
        JSON.stringify({ ok: false, error: { type, message } }),
        { status, headers: { 'Content-Type': 'application/json' } }
    )
}