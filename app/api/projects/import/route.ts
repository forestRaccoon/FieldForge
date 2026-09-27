import { NextResponse } from 'next/server'
import { unpackProject } from '@core/projects'
import { profileRegistry } from '@core/profiles'
import { saveProjectWithMeta, exists } from '@core/projects'
import { ok, errors, withErrorHandling } from '@/app/api/_lib/respond'
import { createLogger } from '@core/utils/logger'

const log = createLogger('ProjectImport')

export async function POST(request: Request): Promise<NextResponse> {
    return withErrorHandling(async () => {
        const body = await request.json()

        // 1. Разбираем пакет
        let unpacked
        try {
            unpacked = unpackProject(body)
        } catch (e) {
            return errors.badRequest((e as Error).message)
        }

        // 2. Импортируем профили
        await profileRegistry.ensureLoaded()

        const importedProfiles: string[] = []
        const skippedProfiles: string[] = []
        const conflicts: Array<{ key: string; reason: string }> = []

        for (const profile of unpacked.profiles) {
            const key = `${profile.code}@${profile.version}`

            // Проверяем конфликты с существующими
            const conflictList = profileRegistry.checkConflicts(profile)
            if (conflictList.length > 0) {
                conflicts.push({
                    key,
                    reason: conflictList.map((c) => c.message).join('; '),
                })
                continue
            }

            const existing = profileRegistry.getByKeySync(key)
            if (existing) {
                // Профиль уже есть — сравним содержимое
                const existingStr = JSON.stringify(existing)
                const newStr = JSON.stringify(profile)

                if (existingStr === newStr) {
                    skippedProfiles.push(key)
                    continue
                }

                // Содержимое разное — не перезаписываем без подтверждения
                conflicts.push({
                    key,
                    reason: 'Профиль уже существует с другим содержимым',
                })
                continue
            }

            // Новый профиль — сохраняем
            await profileRegistry.save(profile)
            importedProfiles.push(key)
        }

        // 3. Сохраняем проект, если нет конфликтов
        if (conflicts.length > 0) {
            return errors.conflict(
                'Не удалось импортировать пакет из-за конфликтов с профилями',
                { conflicts, importedProfiles, skippedProfiles }
            )
        }

        // Проверяем, нет ли уже проекта с таким именем
        const projectName = unpacked.project.meta.name
        const projectExists = await exists(projectName)

        // Сохраняем (если существует — перезапишется, пользователь должен быть предупреждён на фронте)
        const savedName = await saveProjectWithMeta(unpacked.project)

        log.info(`Импортирован пакет: ${savedName}, профилей: ${importedProfiles.length}`)

        return ok({
            projectFileName: savedName,
            projectOverwritten: projectExists,
            importedProfiles,
            skippedProfiles,
        })
    })
}