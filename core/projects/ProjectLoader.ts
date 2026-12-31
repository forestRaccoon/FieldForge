import fs from 'node:fs/promises'
import path from 'node:path'
import {
    AppError,
    PROJECT_FORMAT_VERSION,
    ProjectSchema,
    formatZodIssues,
    parseProjectDocument,
    readStringField,
    type Project,
} from '@core/models'
import { getProjectFilePath, getProjectsDir, sanitizeFileName, PROJECT_FILE_EXT } from '@core/config/paths'
import { createLogger } from '@core/utils/logger'
import { loadProjectCover, projectCoverUrl } from './ProjectCover'
import { sketchProject, type ProjectSketch } from './sketch'

const log = createLogger('ProjectLoader')

// =============================================================================
// СПИСОК
// =============================================================================

export interface ProjectSummary {
    fileName: string
    projectId: string | null
    name: string
    modifiedAt: string | null
    deviceCount: number
    /** Протоколы ПК в порядке добавления. */
    protocols: string[]
    /** Обложка проекта; null — показывается рисунок по умолчанию. */
    imageUrl: string | null
    /** Миниатюра схемы для обложки без фото; null — схема пуста или файл не читается. */
    sketch: ProjectSketch | null
    formatVersion: string | null
    /** false — формат не поддерживается, файл не откроется. */
    supported: boolean
    problem: string | null
}

function isRecord(v: unknown): v is Record<string, unknown> {
    return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function isNotFound(e: unknown): boolean {
    return (e as NodeJS.ErrnoException)?.code === 'ENOENT'
}

function isProjectFile(name: string): boolean {
    return name.endsWith(PROJECT_FILE_EXT) && !name.startsWith('_') && !name.startsWith('.')
}

async function listProjectFileNames(): Promise<string[]> {
    try {
        const files = await fs.readdir(getProjectsDir())
        return files.filter(isProjectFile)
    } catch (e) {
        if (isNotFound(e)) return []
        throw e
    }
}

/** Лёгкое чтение для списка: без полной проверки схемой. */
export async function listProjectSummaries(): Promise<ProjectSummary[]> {
    const result: ProjectSummary[] = []

    for (const file of await listProjectFileNames()) {
        const fileName = file.slice(0, -PROJECT_FILE_EXT.length)
        const summary: ProjectSummary = {
            fileName,
            projectId: null,
            name: fileName,
            modifiedAt: null,
            deviceCount: 0,
            protocols: [],
            imageUrl: null,
            sketch: null,
            formatVersion: null,
            supported: false,
            problem: null,
        }

        try {
            const json: unknown = JSON.parse(await fs.readFile(path.join(getProjectsDir(), file), 'utf-8'))
            summary.formatVersion = readStringField(json, 'formatVersion')
            summary.supported = summary.formatVersion === PROJECT_FORMAT_VERSION || summary.formatVersion === '2.0'
            if (!summary.supported) {
                summary.problem = `Формат ${summary.formatVersion ?? '(не указан)'} не поддерживается`
            }
            if (isRecord(json)) {
                const meta = json.meta
                if (isRecord(meta)) {
                    if (typeof meta.projectId === 'string') {
                        summary.projectId = meta.projectId
                        const cover = await loadProjectCover(meta.projectId)
                        if (cover) summary.imageUrl = projectCoverUrl(meta.projectId, cover)
                    }
                    if (typeof meta.name === 'string') summary.name = meta.name
                    if (typeof meta.modifiedAt === 'string') summary.modifiedAt = meta.modifiedAt
                }
                if (Array.isArray(json.devices)) summary.deviceCount = json.devices.length
                if (Array.isArray(json.environments)) {
                    const kinds = json.environments
                        .map((e) => (isRecord(e) && typeof e.kind === 'string' ? e.kind : null))
                        .filter((k): k is string => k !== null)
                    summary.protocols = [...new Set(kinds)]
                }
            }
            const parsed = summary.supported ? parseProjectDocument(json) : null
            if (parsed?.ok) summary.sketch = sketchProject(parsed.project)
        } catch (e) {
            summary.supported = false
            summary.problem = `Не удалось прочитать: ${(e as Error).message}`
        }

        result.push(summary)
    }

    return result.sort((a, b) => (b.modifiedAt ?? '').localeCompare(a.modifiedAt ?? '') || a.name.localeCompare(b.name))
}

export async function findProjectFileName(projectId: string): Promise<string | null> {
    const summaries = await listProjectSummaries()
    return summaries.find((s) => s.projectId === projectId)?.fileName ?? null
}

// =============================================================================
// ЧТЕНИЕ
// =============================================================================

export async function readProjectFile(fileName: string): Promise<Project> {
    let raw: string
    try {
        raw = await fs.readFile(getProjectFilePath(fileName), 'utf-8')
    } catch (e) {
        if (isNotFound(e)) throw new AppError('project-not-found', `Проект не найден: ${fileName}`, { fileName })
        throw new AppError('internal', `Не удалось прочитать проект: ${(e as Error).message}`)
    }

    let json: unknown
    try {
        json = JSON.parse(raw)
    } catch (e) {
        throw new AppError('schema', `Некорректный JSON в файле проекта: ${(e as Error).message}`, { fileName })
    }

    const parsed = parseProjectDocument(json)
    if (!parsed.ok) {
        if (parsed.reason === 'unsupported-version') {
            throw new AppError('unsupported-format', parsed.issues[0].message, { version: parsed.version }, parsed.issues)
        }
        throw new AppError('schema', 'Проект не прошёл проверку', { fileName }, parsed.issues)
    }
    return parsed.project
}

// =============================================================================
// ЗАПИСЬ
// =============================================================================

export interface WriteProjectOptions {
    /** Имя файла, под которым проект лежал раньше (переименование). */
    previousFileName?: string | null
    /** Новый проект: файл создаётся атомарно и не должен существовать. */
    create?: boolean
}

/**
 * Проверяет проект схемой, выбирает имя файла по meta.name,
 * не даёт перезаписать чужой проект (сравнение без учёта регистра).
 */
export async function writeProjectFile(
    input: unknown,
    options: WriteProjectOptions = {}
): Promise<{ project: Project; fileName: string }> {
    const parsed = ProjectSchema.safeParse(input)
    if (!parsed.success) {
        throw new AppError('schema', 'Проект не прошёл проверку', {}, formatZodIssues(parsed.error, input))
    }
    const project = parsed.data
    const fileName = sanitizeFileName(project.meta.name)
    const target = `${fileName}${PROJECT_FILE_EXT}`.toLowerCase()
    const previous = options.previousFileName ? `${options.previousFileName}${PROJECT_FILE_EXT}`.toLowerCase() : null

    await fs.mkdir(getProjectsDir(), { recursive: true })

    for (const file of await listProjectFileNames()) {
        if (file.toLowerCase() !== target || file.toLowerCase() === previous) continue
        let ownerId: string | null = null
        try {
            const json: unknown = JSON.parse(await fs.readFile(path.join(getProjectsDir(), file), 'utf-8'))
            const meta = isRecord(json) ? json.meta : null
            ownerId = isRecord(meta) && typeof meta.projectId === 'string' ? meta.projectId : null
        } catch {
            // нечитаемый файл тоже считаем чужим
        }
        if (ownerId !== project.meta.projectId) {
            throw new AppError('project-exists', `Проект с именем "${project.meta.name}" уже существует`, {
                name: project.meta.name,
            })
        }
    }

    const filePath = getProjectFilePath(fileName)
    const json = JSON.stringify(project, null, 2)

    if (options.create) {
        try {
            await fs.writeFile(filePath, json, { encoding: 'utf-8', flag: 'wx' })
        } catch (e) {
            if ((e as NodeJS.ErrnoException).code === 'EEXIST') {
                throw new AppError('project-exists', `Проект с именем "${project.meta.name}" уже существует`, {
                    name: project.meta.name,
                })
            }
            throw e
        }
    } else {
        const tmp = `${filePath}.tmp`
        await fs.writeFile(tmp, json, 'utf-8')
        await fs.rename(tmp, filePath)
    }

    if (options.previousFileName && previous !== target) {
        await fs.unlink(getProjectFilePath(options.previousFileName)).catch((e) => {
            if (!isNotFound(e)) log.warn(`Не удалось удалить старый файл проекта: ${(e as Error).message}`)
        })
    }

    log.info(`Сохранён проект: ${fileName}`)
    return { project, fileName }
}

export async function deleteProjectFile(fileName: string): Promise<boolean> {
    try {
        await fs.unlink(getProjectFilePath(fileName))
        log.info(`Удалён проект: ${fileName}`)
        return true
    } catch (e) {
        if (isNotFound(e)) return false
        throw e
    }
}