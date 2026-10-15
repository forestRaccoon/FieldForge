import { randomUUID } from 'node:crypto'
import {
    AppError,
    PROJECT_FORMAT_VERSION,
    getUsedProfileKeys,
    type Profile,
    type Project,
} from '@core/models'
import { profileRegistry } from '@core/profiles'
import { deleteProjectFile, findProjectFileName, readProjectFile, writeProjectFile } from './ProjectLoader'
import { deleteProjectCover } from './ProjectCover'

/** Пустой проект: протоколы ПК и устройства добавляются на схеме. */
export async function createProject(name: string): Promise<{ project: Project; fileName: string }> {
    const now = new Date().toISOString()
    return writeProjectFile(
        {
            formatVersion: PROJECT_FORMAT_VERSION,
            meta: { projectId: randomUUID(), name: name.trim(), createdAt: now, modifiedAt: now },
            environments: [],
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