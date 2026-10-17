import { AppError } from '@core/models'
import { withUploadedArchive } from '@core/system/archive'
import { analyzeProfilesArchive, applyProfilesArchive, summarizeProfilesArchive } from '@core/system/archiveImport'
import { rejectReason } from '@/app/api/_lib/guard'
import { ok, withErrorHandling } from '@/app/api/_lib/respond'

/**
 * Тело — ZIP-архив; ?mode=preview|apply, ?overwrite=true|false.
 * Архив присылается дважды (просмотр и применение): применение проверяет его заново.
 */
export async function POST(request: Request) {
    return withErrorHandling(async () => {
        const reason = rejectReason(request)
        if (reason) throw new AppError('forbidden', reason)
        const query = new URL(request.url).searchParams
        return withUploadedArchive(request.body, async (archive, staging) => {
            const analysis = await analyzeProfilesArchive(archive, staging)
            if (query.get('mode') !== 'apply') return ok(summarizeProfilesArchive(analysis))
            return ok(await applyProfilesArchive(analysis, { overwrite: query.get('overwrite') === 'true' }))
        })
    })
}
