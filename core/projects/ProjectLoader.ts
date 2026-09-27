import fs from 'node:fs/promises'
import path from 'node:path'
import { ZodError } from 'zod'
import {
    ProjectSchema,
    type Project,
} from '@core/models'
import {
    getProjectsDir,
    getProjectFilePath,
    sanitizeFileName,
} from '@core/config/paths'
import { createLogger } from '@core/utils/logger'

const log = createLogger('ProjectLoader')

// =============================================================================
// ТИПЫ
// =============================================================================

export interface ProjectFileInfo {
    /** Имя файла без расширения — оно же имя проекта. */
    fileName: string
    /** Полный путь к файлу. */
    filePath: string
}

export interface ProjectLoadError {
    filePath: string
    message: string
    details?: Array<{ path: string; message: string }>
}

export interface ListProjectsResult {
    projects: ProjectFileInfo[]
    errors: ProjectLoadError[]
}

// =============================================================================
// СПИСОК ПРОЕКТОВ
// =============================================================================

/**
 * Возвращает список файлов проектов в каталоге.
 * Не читает содержимое — только имена файлов.
 * Для отображения списка в UI этого достаточно.
 */
export async function listProjectFiles(): Promise<ListProjectsResult> {
    const projectsDir = getProjectsDir()
    const projects: ProjectFileInfo[] = []
    const errors: ProjectLoadError[] = []

    if (!(await pathExists(projectsDir))) {
        log.warn(`Каталог проектов не найден: ${projectsDir}`)
        return { projects, errors }
    }

    let files: string[]
    try {
        files = await fs.readdir(projectsDir)
    } catch (e) {
        errors.push({
            filePath: projectsDir,
            message: `Не удалось прочитать каталог: ${(e as Error).message}`,
        })
        return { projects, errors }
    }

    for (const file of files) {
        if (!file.endsWith('.json')) continue

        projects.push({
            fileName: file.slice(0, -'.json'.length),
            filePath: path.join(projectsDir, file),
        })
    }

    return { projects, errors }
}

// =============================================================================
// ЗАГРУЗКА ПРОЕКТА
// =============================================================================

/**
 * Загружает проект по имени файла (без .json).
 * Возвращает null, если файла нет.
 * Бросает исключение, если файл есть, но невалиден.
 */
export async function loadProject(fileName: string): Promise<Project | null> {
    const filePath = getProjectFilePath(fileName)

    if (!(await pathExists(filePath))) {
        return null
    }

    let raw: string
    try {
        raw = await fs.readFile(filePath, 'utf-8')
    } catch (e) {
        throw new Error(`Не удалось прочитать файл проекта: ${(e as Error).message}`)
    }

    let json: unknown
    try {
        json = JSON.parse(raw)
    } catch (e) {
        throw new Error(`Некорректный JSON в файле проекта: ${(e as Error).message}`)
    }

    const result = ProjectSchema.safeParse(json)
    if (!result.success) {
        const details = formatZodError(result.error)
        const message = details.map((d) => `${d.path}: ${d.message}`).join('; ')
        throw new Error(`Проект не прошёл валидацию: ${message}`)
    }

    return result.data
}

// =============================================================================
// СОХРАНЕНИЕ ПРОЕКТА
// =============================================================================

/**
 * Сохраняет проект в файл.
 * Атомарная запись: tmp-файл + rename.
 *
 * Имя файла определяется по `meta.name`. Если проект был переименован,
 * старое имя файла нужно удалить отдельно (см. deleteProject).
 */
export async function saveProject(project: Project): Promise<string> {
    const projectsDir = getProjectsDir()
    await fs.mkdir(projectsDir, { recursive: true })

    const fileName = sanitizeFileName(project.meta.name)
    const filePath = path.join(projectsDir, `${fileName}.json`)
    const tmpPath = `${filePath}.tmp`

    const json = JSON.stringify(project, null, 2)
    await fs.writeFile(tmpPath, json, 'utf-8')
    await fs.rename(tmpPath, filePath)

    log.info(`Сохранён проект: ${fileName}`)
    return fileName
}

// =============================================================================
// УДАЛЕНИЕ
// =============================================================================

/**
 * Удаляет файл проекта по имени.
 * Возвращает true, если файл был удалён, false — если его не было.
 */
export async function deleteProject(fileName: string): Promise<boolean> {
    const filePath = getProjectFilePath(fileName)

    if (!(await pathExists(filePath))) {
        return false
    }

    await fs.unlink(filePath)
    log.info(`Удалён проект: ${fileName}`)
    return true
}

// =============================================================================
// ПРОВЕРКА СУЩЕСТВОВАНИЯ
// =============================================================================

export async function projectExists(fileName: string): Promise<boolean> {
    const filePath = getProjectFilePath(fileName)
    return pathExists(filePath)
}

// =============================================================================
// УТИЛИТЫ
// =============================================================================

async function pathExists(filePath: string): Promise<boolean> {
    try {
        await fs.access(filePath)
        return true
    } catch {
        return false
    }
}

function formatZodError(
    error: ZodError
): Array<{ path: string; message: string }> {
    return error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
    }))
}