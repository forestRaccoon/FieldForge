import { AppError } from '@core/models'
import { projectRuntimes } from '@core/runtime'
import { withUploadedArchive } from '@core/system/archive'
import { analyzeProjectsArchive, applyProjectsArchive, summarizeProjectsArchive } from '@core/system/archiveImport'
import { rejectReason } from '@/app/api/_lib/guard'
import { ok, withErrorHandling } from '@/app/api/_lib/respond'

/** Тело — ZIP-архив; ?mode=preview|apply, ?overwrite=true|false. */
export async function POST(request: Request) {
    return withErrorHandling(async () => {
        const reason = rejectReason(request)
        if (reason) throw new AppError('forbidden', reason)
        const query = new URL(request.url).searchParams
        return withUploadedArchive(request.body, async (archive) => {
            const openIds = new Set(projectRuntimes.list().map((p) => p.projectId))
            const analysis = await analyzeProjectsArchive(archive, openIds)
            if (query.get('mode') !== 'apply') return ok(summarizeProjectsArchive(analysis))
            return ok(await applyProjectsArchive(analysis, { overwrite: query.get('overwrite') === 'true' }))
        })
    })
}
