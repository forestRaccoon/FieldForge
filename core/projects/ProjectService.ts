import { randomUUID } from 'node:crypto'
import {
    type Project,
    type ProjectEnvironment,
    type ProjectMeta,
    PROJECT_FORMAT_VERSION,
    getUsedProfileKeys,
    type Profile,
} from '@core/models'
import { profileRegistry } from '@core/profiles'
import {
    listProjectFiles,
    loadProject,
    saveProject as saveProjectFile,
    deleteProject as deleteProjectFile,
    projectExists,
    type ListProjectsResult,
    type ProjectLoadError,
} from './ProjectLoader'
import { createLogger } from '@core/utils/logger'

const log = createLogger('ProjectService')

// =============================================================================
// ТИПЫ
// =============================================================================

/**
 * Проект с резолвленными профилями.
 * Отдаётся в UI: содержит и сам проект, и все используемые профили.
 */
export interface ResolvedProject {
    project: Project
    /** Ключ профиля → сам профиль. */
    profiles: Record<string, Profile>
}

export type LoadProjectResult =
    | { ok: true; resolved: ResolvedProject }
    | { ok: false; error: LoadProjectError }

export interface LoadProjectError {
    type:
        | 'not-found'
        | 'invalid-json'
        | 'schema'
        | 'missing-profile'
        | 'read-error'
    message: string
    details?: Array<{ path: string; message: string }>
    /** Для типа 'missing-profile' — какие ключи не найдены. */
    missingProfiles?: string[]
}


// =============================================================================
// ЗАГРУЗКА
// =============================================================================

/**
 * Список проектов для отображения в UI.
 * Читает только имена файлов, содержимое — по клику.
 */
export async function listProjects(): Promise<ListProjectsResult> {
    return listProjectFiles()
}

/**
 * Загружает проект и резолвит все используемые профили через реестр.
 *
 * Если хотя бы один profileRef не разрешается — ошибка загрузки
 * с перечислением отсутствующих ключей.
 */
export async function loadProjectForEditing(
    fileName: string
): Promise<LoadProjectResult> {
    // 1. Читаем и валидируем файл
    let project: Project | null
    try {
        project = await loadProject(fileName)
    } catch (e) {
        const msg = (e as Error).message
        // Различаем типы ошибок по тексту — так проще, чем тащить типизацию из лоадера
        if (msg.includes('Некорректный JSON')) {
            return { ok: false, error: { type: 'invalid-json', message: msg } }
        }
        if (msg.includes('не прошёл валидацию')) {
            return { ok: false, error: { type: 'schema', message: msg } }
        }
        return { ok: false, error: { type: 'read-error', message: msg } }
    }

    if (!project) {
        return {
            ok: false,
            error: { type: 'not-found', message: `Проект "${fileName}" не найден` },
        }
    }

    // 2. Убеждаемся, что реестр профилей загружен
    await profileRegistry.ensureLoaded()

    // 3. Резолвим все профили из profiles[]
    const profiles: Record<string, Profile> = {}
    const missing: string[] = []

    for (const key of project.profiles) {
        const profile = await profileRegistry.getByKey(key)
        if (!profile) {
            missing.push(key)
        } else {
            profiles[key] = profile
        }
    }

    // 4. Если чего-то не хватает — ошибка
    if (missing.length > 0) {
        return {
            ok: false,
            error: {
                type: 'missing-profile',
                message: `В каталоге отсутствуют профили, используемые проектом: ${missing.join(', ')}`,
                missingProfiles: missing,
            },
        }
    }

    // 5. Дополнительная проверка: все device.profileRef есть в profiles
    //    (схема это уже проверяет, но подстрахуемся)
    for (const device of project.devices) {
        if (device.status === 'identified' && !(device.profileRef in profiles)) {
            return {
                ok: false,
                error: {
                    type: 'missing-profile',
                    message: `Устройство "${device.name}" ссылается на профиль ${device.profileRef}, но он отсутствует в резолвленном наборе`,
                    missingProfiles: [device.profileRef],
                },
            }
        }
    }

    log.info(`Загружен проект: ${fileName} (${project.devices.length} устройств)`)

    return {
        ok: true,
        resolved: { project, profiles },
    }
}

// =============================================================================
// СОЗДАНИЕ
// =============================================================================

/**
 * Создаёт новый пустой проект с заданным именем и окружением.
 * Не сохраняет на диск — пользователь сначала работает, потом сохраняет.
 */
export function createProject(
    name: string,
    environment: ProjectEnvironment
): Project {
    const now = new Date().toISOString()

    const meta: ProjectMeta = {
        name,
        createdAt: now,
        modifiedAt: now,
        projectId: randomUUID(),
    }

    const project: Project = {
        formatVersion: PROJECT_FORMAT_VERSION,
        meta,
        environment,
        profiles: [],
        devices: [],
    }

    log.info(`Создан новый проект: ${name}`)
    return project
}

// =============================================================================
// СОХРАНЕНИЕ
// =============================================================================

/**
 * Сохраняет проект:
 *   1. Синхронизирует profiles[] с реально используемыми профилями
 *   2. Обновляет modifiedAt
 *   3. Пишет файл
 *
 * Возвращает имя файла (может отличаться от исходного, если проект переименован).
 *
 * ВАЖНО: если проект был переименован, вызывающий код должен удалить
 * старый файл отдельно, если он знал старое имя.
 */
export async function saveProjectWithMeta(
    project: Project,
    options: { previousFileName?: string } = {}
): Promise<string> {
    // 1. Синхронизируем profiles[]
    const usedKeys = getUsedProfileKeys(project)
    const updated: Project = {
        ...project,
        profiles: usedKeys,
        meta: {
            ...project.meta,
            modifiedAt: new Date().toISOString(),
        },
    }

    // 2. Сохраняем
    const fileName = await saveProjectFile(updated)

    // 3. Если имя файла изменилось — удаляем старый
    if (
        options.previousFileName &&
        options.previousFileName !== fileName &&
        (await projectExists(options.previousFileName))
    ) {
        await deleteProjectFile(options.previousFileName)
        log.info(`Удалён старый файл проекта: ${options.previousFileName}`)
    }

    return fileName
}

// =============================================================================
// УДАЛЕНИЕ
// =============================================================================

/**
 * Удаляет проект по имени файла.
 */
export async function deleteProject(fileName: string): Promise<boolean> {
    return deleteProjectFile(fileName)
}

// =============================================================================
// ПРОВЕРКА СУЩЕСТВОВАНИЯ
// =============================================================================

/**
 * Проверяет, существует ли проект с таким именем файла.
 */
export async function exists(fileName: string): Promise<boolean> {
    return projectExists(fileName)
}

// =============================================================================
// РАБОТА С УСТРОЙСТВАМИ (хелперы для UI)
// =============================================================================

/**
 * Возвращает список ключей профилей, которые используются в проекте,
 * но отсутствуют в profiles[]. Полезно для проверки перед сохранением.
 *
 * В норме должно возвращать пустой массив, потому что profiles[] синхронизируется
 * перед сохранением. Но если пользователь редактировал JSON вручную — может быть полезно.
 */
export function findMissingProfileRefs(
    project: Project,
    availableKeys: Set<string>
): string[] {
    const missing: string[] = []
    for (const key of getUsedProfileKeys(project)) {
        if (!availableKeys.has(key)) {
            missing.push(key)
        }
    }
    return missing
}