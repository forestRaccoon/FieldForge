import { NextResponse } from 'next/server'
import { getProjectsDir } from '@core/config/paths'
import { unpackDirectory } from '@core/system/archive'
import { ok, errors, withErrorHandling } from '@/app/api/_lib/respond'
import { createLogger } from '@core/utils/logger'

const log = createLogger('importProjects')

export async function POST(request: Request): Promise<NextResponse> {
    return withErrorHandling(async () => {
        const formData = await request.formData()
        const file = formData.get('file')

        if (!(file instanceof File)) {
            return errors.badRequest('Файл не передан')
        }

        const arrayBuffer = await file.arrayBuffer()
        const buffer = Buffer.from(arrayBuffer)

        let result
        try {
            result = unpackDirectory({
                buffer,
                targetDir: getProjectsDir(),
                expectedRoot: 'projects',
            })
        } catch (e) {
            return errors.badRequest((e as Error).message)
        }

        log.info(
            `Импорт проектов: +${result.added}, перезаписано ${result.overwritten}`
        )

        return ok({
            added: result.added,
            overwritten: result.overwritten,
            skipped: result.skipped,
            addedFiles: result.addedFiles,
            overwrittenFiles: result.overwrittenFiles,
        })
    })
}