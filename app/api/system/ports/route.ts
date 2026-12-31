import { portClaims } from '@core/runtime'
import { listComPorts } from '@core/system/listComPorts'
import { ok, withErrorHandling } from '@/app/api/_lib/respond'

export const dynamic = 'force-dynamic'

/** COM-порты ПК; занятые линией открытого проекта помечены busyBy. */
export async function GET() {
    return withErrorHandling(async () =>
        ok(
            (await listComPorts()).map((port) => {
                const holder = portClaims.holder(`serial:${port.path}`)
                return holder ? { ...port, busyBy: holder.projectName } : port
            })
        )
    )
}
