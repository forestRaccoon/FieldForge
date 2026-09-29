import { NextResponse } from 'next/server'
import { getProfilesDir } from '@core/config/paths'
import { unpackDirectory } from '@core/system/archive'
import { profileRegistry } from '@core/profiles'
import { ok, errors, withErrorHandling } from '@/app/api/_lib/respond'
import { createLogger } from '@core/utils/logger'

const log = createLogger('importProfiles')

/**
 * Профиль — это .json-файл, имя которого не начинается с "_".
 * Служебные _vendor.json / _device.* не считаются.
 */
function isProfileFile(relativePath: string): boolean {
    const base = relativePath.split(/[\\/]/).pop() ?? ''
    if (base.startsWith('_')) return false
    return base.endsWith('.json')
}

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
                targetDir: getProfilesDir(),
                expectedRoot: 'profiles',
            })
        } catch (e) {
            return errors.badRequest((e as Error).message)
        }

        // Перезагружаем реестр, чтобы новые профили стали доступны
        const reloadResult = await profileRegistry.reload()

        // Считаем только профили, а не все файлы подряд
        const addedProfiles = result.addedFiles.filter(isProfileFile).length
        const overwrittenProfiles = result.overwrittenFiles.filter(isProfileFile).length

        log.info(
            `Импорт профилей: +${addedProfiles}, перезаписано ${overwrittenProfiles} ` +
            `(файлов: +${result.added}, ~${result.overwritten})`
        )

        return ok({
            // Осмысленные числа для UI
            added: addedProfiles,
            overwritten: overwrittenProfiles,
            // Служебные — на случай отладки
            skipped: result.skipped,
            addedFiles: result.addedFiles,
            overwrittenFiles: result.overwrittenFiles,
            loadErrors: reloadResult.errors,
        })
    })
}