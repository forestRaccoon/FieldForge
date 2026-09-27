import { NextResponse } from 'next/server'
import { z } from 'zod'
import { sessionRegistry } from '@/app/api/_lib/sessionRegistry'
import { scanRegistry } from '@/app/api/_lib/scanRegistry'
import { ok, fail, errors, withErrorHandling } from '@/app/api/_lib/respond'

// =============================================================================
// СХЕМА
// =============================================================================

const StartScanBodySchema = z.object({
    /** Диапазон slaveId для RTU (по умолчанию 1–247). */
    slaveIdRange: z.tuple([z.number(), z.number()]).optional(),
    /** Таймаут одного запроса, мс. */
    timeout: z.number().int().positive().optional(),
})

// =============================================================================
// POST — запустить сканирование
// =============================================================================

export async function POST(
    request: Request,
    { params }: { params: Promise<{ fileName: string }> }
): Promise<NextResponse> {
    return withErrorHandling(async () => {
        const { fileName } = await params
        const decoded = decodeURIComponent(fileName)

        const manager = sessionRegistry.get(decoded)
        if (!manager) {
            return fail(
                'session-not-open',
                `Сессия проекта не открыта: ${decoded}`,
                409
            )
        }

        const project = manager.getProject()
        if (!project) {
            return fail('session-not-open', 'Проект не открыт', 409)
        }

        let body: unknown = {}
        try {
            body = await request.json()
        } catch {
            // Пустое тело — дефолты
        }

        const input = StartScanBodySchema.parse(body)

        if (project.environment.type === 'rtu') {
            // Для RTU нужен транспорт сессии
            const transport = manager.getTransportDescription()
            if (!transport) {
                return errors.conflict('Транспорт RTU не открыт')
            }

            // Получаем транспорт из менеджера (нужен метод)
            // Пока предполагаем, что менеджер предоставляет транспорт
            const rtuTransport = (manager as unknown as { getTransport?: () => unknown }).getTransport?.()
            if (!rtuTransport) {
                return errors.conflict('Не удалось получить транспорт RTU')
            }

            const scanId = scanRegistry.startRtu({
                transport: rtuTransport as never,
                slaveIdRange: input.slaveIdRange,
                timeout: input.timeout,
            })

            return ok({ scanId })
        }

        // TCP
        const scanId = scanRegistry.startTcp({
            network: project.environment.tcp.network,
            port: project.environment.tcp.port,
            unitId: project.environment.tcp.unitId,
            timeout: input.timeout ?? project.environment.tcp.timeout,
            concurrency: project.environment.tcp.concurrency,
        })

        return ok({ scanId })
    })
}