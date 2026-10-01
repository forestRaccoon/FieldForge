import {
    AppError,
    PACKAGE_KIND,
    PACKAGE_VERSION,
    getUsedProfileKeys,
    parsePackageDocument,
    type Profile,
    type Project,
    type ProjectPackage,
} from '@core/models'
import { sanitizeFileName } from '@core/config/paths'
import { analyzeProfileInput, commitProfileImport, profileRegistry, type ProfileImportAnalysis } from '@core/profiles'
import { listProjectSummaries, writeProjectFile } from './ProjectLoader'
import { loadProjectById } from './ProjectService'

// =============================================================================
// ЭКСПОРТ
// =============================================================================

export async function packProject(projectId: string): Promise<{ pkg: ProjectPackage; fileName: string }> {
    const { project, fileName } = await loadProjectById(projectId)
    await profileRegistry.ensureLoaded()

    const profiles: Record<string, Profile> = {}
    const missing: string[] = []
    for (const key of getUsedProfileKeys(project)) {
        const p = await profileRegistry.getOrLoad(key)
        if (p) profiles[key] = p
        else missing.push(key)
    }
    if (missing.length > 0) {
        throw new AppError('profile-not-found', `В каталоге нет профилей: ${missing.join(', ')}`, {
            keys: missing.join(', '),
        })
    }

    return {
        pkg: { kind: PACKAGE_KIND, packageVersion: PACKAGE_VERSION, exportedAt: new Date().toISOString(), project, profiles },
        fileName,
    }
}

// =============================================================================
// ИМПОРТ: АНАЛИЗ → ПОДТВЕРЖДЕНИЕ → ЗАПИСЬ
// =============================================================================

export type PackageProfileStatus = 'new' | 'same' | 'different' | 'conflict'

export interface PackageAnalysis {
    project: Project
    projectStatus: 'new' | 'exists' | 'name-taken'
    /** Файл существующего проекта с тем же projectId. */
    existingFileName: string | null
    profiles: Array<{ key: string; status: PackageProfileStatus; message: string | null; analysis: ProfileImportAnalysis }>
}

/** Ничего не записывает. Бросает AppError, если пакет некорректен. */
export async function analyzePackage(input: unknown): Promise<PackageAnalysis> {
    const parsed = parsePackageDocument(input)
    if (!parsed.ok) {
        const code = parsed.reason === 'schema' ? 'schema' : 'unsupported-format'
        throw new AppError(code, parsed.issues[0]?.message ?? 'Некорректный пакет', {}, parsed.issues)
    }

    await profileRegistry.ensureLoaded()
    const profiles = parsed.profiles.map((profile) => {
        const analysis = analyzeProfileInput(profile)
        const status: PackageProfileStatus =
            analysis.conflicts.length > 0 ? 'conflict' : analysis.existing === 'none' ? 'new' : analysis.existing
        return { key: analysis.key, status, message: analysis.conflicts[0]?.message ?? null, analysis }
    })

    const summaries = await listProjectSummaries()
    const byId = summaries.find((s) => s.projectId === parsed.project.meta.projectId)
    const target = sanitizeFileName(parsed.project.meta.name).toLowerCase()
    const byName = summaries.find((s) => s.fileName.toLowerCase() === target && s.projectId !== parsed.project.meta.projectId)

    return {
        project: parsed.project,
        projectStatus: byName ? 'name-taken' : byId ? 'exists' : 'new',
        existingFileName: byId?.fileName ?? null,
        profiles,
    }
}

/** Сначала все проверки, потом запись — частичного импорта не бывает (кроме сбоя диска). */
export async function applyPackage(
    analysis: PackageAnalysis,
    options: { overwriteProject?: boolean; overwriteProfiles?: boolean } = {}
): Promise<{ fileName: string; importedProfiles: string[]; skippedProfiles: string[] }> {
    const conflict = analysis.profiles.find((p) => p.status === 'conflict')
    if (conflict) throw new AppError('profile-conflict', conflict.message ?? 'Конфликт профилей', { key: conflict.key })

    const different = analysis.profiles.filter((p) => p.status === 'different')
    if (different.length > 0 && !options.overwriteProfiles) {
        throw new AppError('profile-exists', `В каталоге уже есть другие версии профилей: ${different.map((p) => p.key).join(', ')}`, {
            keys: different.map((p) => p.key).join(', '),
        })
    }
    if (analysis.projectStatus === 'name-taken') {
        throw new AppError('project-exists', `Проект с именем "${analysis.project.meta.name}" уже существует`, {
            name: analysis.project.meta.name,
        })
    }
    if (analysis.projectStatus === 'exists' && !options.overwriteProject) {
        throw new AppError('project-exists', `Проект "${analysis.project.meta.name}" уже есть. Перезаписать?`, {
            name: analysis.project.meta.name,
        })
    }

    const importedProfiles: string[] = []
    const skippedProfiles: string[] = []
    for (const p of analysis.profiles) {
        const { written } = await commitProfileImport(p.analysis, { allowOverwrite: options.overwriteProfiles })
        ;(written ? importedProfiles : skippedProfiles).push(p.key)
    }

    const { fileName } = await writeProjectFile(analysis.project, { previousFileName: analysis.existingFileName })
    return { fileName, importedProfiles, skippedProfiles }
}