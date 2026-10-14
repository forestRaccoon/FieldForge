import { randomUUID } from 'node:crypto'
import {
    AppError,
    EnvironmentSchema,
    PROJECT_FORMAT_VERSION,
    PROTOCOL_INFO,
    formatZodIssues,
    getUsedProfileKeys,
    type Profile,
    type Project,
} from '@core/models'
import { profileRegistry } from '@core/profiles'
import { isProtocolAvailable } from '@core/protocols/catalog'
import { deleteProjectFile, findProjectFileName, readProjectFile, writeProjectFile } from './ProjectLoader'
import { deleteProjectCover } from './ProjectCover'

/** environment — без id; id присваивается здесь. */
export async function createProject(
    name: string,
    environment: Record<string, unknown>
): Promise<{ project: Project; fileName: string }> {
    const env = EnvironmentSchema.safeParse({ ...environment, id: randomUUID() })
    if (!env.success) {
        throw new AppError('schema', 'Настройки окружения не прошли проверку', {}, formatZodIssues(env.error, environment))
    }
    if (!isProtocolAvailable(env.data.kind)) {
        throw new AppError('protocol-unsupported', `${PROTOCOL_INFO[env.data.kind].label} пока не поддерживается`, {
            kind: env.data.kind,
        })
    }

    const now = new Date().toISOString()
    return writeProjectFile(
        {
            formatVersion: PROJECT_FORMAT_VERSION,
            meta: { projectId: randomUUID(), name: name.trim(), createdAt: now, modifiedAt: now },
            environments: [env.data],
            devices: [],
        },
        { create: true }
    )
}

export async function loadProjectById(projectId: string): Promise<{ project: Project; fileName: string }> {
    const fileName = await findProjectFileName(projectId)
    if (!fileName) throw new AppError('project-not-found', 'Проект не найден', { projectId })
    return { project: await readProjectFile(fileName), fileName }
}

export async function deleteProjectById(projectId: string): Promise<void> {
    const fileName = await findProjectFileName(projectId)
    if (!fileName || !(await deleteProjectFile(fileName))) {
        throw new AppError('project-not-found', 'Проект не найден', { projectId })
    }
    await deleteProjectCover(projectId)
}

/** Профили, которые используют устройства. Отсутствующие не мешают открытию. */
export async function resolveProjectProfiles(
    project: Project
): Promise<{ profiles: Map<string, Profile>; missing: string[] }> {
    await profileRegistry.ensureLoaded()
    const profiles = new Map<string, Profile>()
    const missing: string[] = []
    for (const key of getUsedProfileKeys(project)) {
        const p = await profileRegistry.getOrLoad(key)
        if (p) profiles.set(key, p)
        else missing.push(key)
    }
    return { profiles, missing }
}