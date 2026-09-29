import { NextResponse } from 'next/server'
import { getProjectsDir } from '@core/config/paths'
import { unpackDirectory } from '@core/system/archive'
import { ok, errors, withErrorHandling } from '@/app/api/_lib/respond'
import { createLogger } from '@core/utils/logger'

const log = createLogger('importProjects')

// =============================================================================
// ФИЛЬТР
// =============================================================================

/**
 * Проект — это .json-файл, имя которого не начинается с "_".
 * Служебные файлы (если когда-нибудь появятся) будут отфильтрованы.
 */
function isProjectFile(relativePath: string): boolean {
    const base = relativePath.split(/[\\/]/).pop() ?? ''
    if (base.startsWith('_')) return false
    return base.endsWith('.json')
}

// =============================================================================
// POST — импорт архива проектов
// =============================================================================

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

        // Считаем только проекты, а не все файлы подряд
        const addedProjects = result.addedFiles.filter(isProjectFile).length
        const overwrittenProjects = result.overwrittenFiles.filter(isProjectFile).length

        log.info(
            `Импорт проектов: +${addedProjects}, перезаписано ${overwrittenProjects} ` +
            `(файлов: +${result.added}, ~${result.overwritten})`
        )

        return ok({
            // Осмысленные числа для UI
            added: addedProjects,
            overwritten: overwrittenProjects,
            // Служебные — на случай отладки
            skipped: result.skipped,
            addedFiles: result.addedFiles,
            overwrittenFiles: result.overwrittenFiles,
        })
    })
}