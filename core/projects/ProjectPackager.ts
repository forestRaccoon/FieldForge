import {
    ProjectPackageSchema,
    PACKAGE_VERSION,
    type ProjectPackage,
    type Project,
    type Profile,
    getProfileKey,
    parseProfileKey,
} from '@core/models'
import { profileRegistry } from '@core/profiles'
import { loadProject } from './ProjectLoader'
import { createLogger } from '@core/utils/logger'

const log = createLogger('ProjectPackager')

/**
 * Собирает пакет проекта: сам проект + все используемые профили.
 */
export async function packProject(fileName: string): Promise<ProjectPackage | null> {
    const project = await loadProject(fileName)
    if (!project) return null

    await profileRegistry.ensureLoaded()

    const profiles: Record<string, Profile> = {}
    const missing: string[] = []

    for (const key of project.profiles) {
        const profile = await profileRegistry.getByKey(key)
        if (profile) {
            profiles[key] = profile
        } else {
            missing.push(key)
        }
    }

    if (missing.length > 0) {
        throw new Error(
            `Не удалось собрать пакет — в каталоге отсутствуют профили: ${missing.join(', ')}`
        )
    }

    return {
        kind: 'field-forge-package',
        packageVersion: PACKAGE_VERSION,
        exportedAt: new Date().toISOString(),
        project,
        profiles,
    }
}

/**
 * Распаковывает пакет: возвращает проект и профили для импорта.
 * Ничего не сохраняет — только валидирует и разбирает.
 */
export function unpackProject(input: unknown): {
    project: Project
    profiles: Profile[]
} {
    const parsed = ProjectPackageSchema.safeParse(input)
    if (!parsed.success) {
        const issues = parsed.error.issues
            .map((i) => `${i.path.join('.')}: ${i.message}`)
            .join('; ')
        throw new Error(`Пакет не прошёл валидацию: ${issues}`)
    }

    const profiles = Object.values(parsed.data.profiles)
    return {
        project: parsed.data.project,
        profiles,
    }
}