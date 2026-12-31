import { projectRuntimes } from '@core/runtime'
import { ok, withErrorHandling } from '@/app/api/_lib/respond'

export const dynamic = 'force-dynamic'

/** Открытые проекты: сводка для рельса и главной. */
export async function GET() {
    return withErrorHandling(async () => ok({ open: projectRuntimes.list() }))
}
