import { AppError } from '@core/models'
import { MAX_ARCHIVE_BYTES } from '@core/system/archive'
import { analyzeProfilesArchive, applyProfilesArchive, summarizeProfilesArchive } from '@core/system/archiveImport'
import { ok, withErrorHandling } from '@/app/api/_lib/respond'

/**
 * multipart: file, mode = preview | apply, overwrite = true | false.
 * Архив присылается дважды (просмотр и применение): применение проверяет его заново.
 */
export async function POST(request: Request) {
    return withErrorHandling(async () => {
        if (Number(request.headers.get('content-length') ?? '0') > MAX_ARCHIVE_BYTES + 1024 * 1024) {
            throw new AppError('bad-request', `Архив больше ${MAX_ARCHIVE_BYTES / 1024 / 1024} МБ`)
        }
        const form = await request.formData()
        const file = form.get('file')
        if (!(file instanceof File)) throw new AppError('bad-request', 'Файл не передан')
        if (file.size > MAX_ARCHIVE_BYTES) throw new AppError('bad-request', `Архив больше ${MAX_ARCHIVE_BYTES / 1024 / 1024} МБ`)

        const analysis = await analyzeProfilesArchive(Buffer.from(await file.arrayBuffer()))
        if (form.get('mode') !== 'apply') return ok(summarizeProfilesArchive(analysis))
        return ok(await applyProfilesArchive(analysis, { overwrite: form.get('overwrite') === 'true' }))
    })
}