import { AppError } from '@core/models'
import { projectRuntime } from '@core/runtime'
import { MAX_ARCHIVE_BYTES } from '@core/system/archive'
import { analyzeProjectsArchive, applyProjectsArchive, summarizeProjectsArchive } from '@core/system/archiveImport'
import { ok, withErrorHandling } from '@/app/api/_lib/respond'

export async function POST(request: Request) {
    return withErrorHandling(async () => {
        if (Number(request.headers.get('content-length') ?? '0') > MAX_ARCHIVE_BYTES + 1024 * 1024) {
            throw new AppError('bad-request', `Архив больше ${MAX_ARCHIVE_BYTES / 1024 / 1024} МБ`)
        }
        const form = await request.formData()
        const file = form.get('file')
        if (!(file instanceof File)) throw new AppError('bad-request', 'Файл не передан')
        if (file.size > MAX_ARCHIVE_BYTES) throw new AppError('bad-request', `Архив больше ${MAX_ARCHIVE_BYTES / 1024 / 1024} МБ`)

        const openId = projectRuntime.getSnapshot()?.project.meta.projectId ?? null
        const analysis = await analyzeProjectsArchive(Buffer.from(await file.arrayBuffer()), openId)
        if (form.get('mode') !== 'apply') return ok(summarizeProjectsArchive(analysis))
        return ok(await applyProjectsArchive(analysis, { overwrite: form.get('overwrite') === 'true' }))
    })
}