import { projectRuntime } from '@core/runtime'
import { ok, withErrorHandling } from '@/app/api/_lib/respond'

export const dynamic = 'force-dynamic'

/** Снимок открытого проекта; null — проект не открыт. */
export async function GET() {
    return withErrorHandling(async () => ok({ snapshot: projectRuntime.getSnapshot() }))
}