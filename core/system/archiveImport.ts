import fs from 'node:fs/promises'
import path from 'node:path'
import { AppError, isAppError, parseProjectDocument, type Project, type SchemaIssue } from '@core/models'
import { getProfilesDir, sanitizeFileName } from '@core/config/paths'
import {
    MANUALS_DIR,
    MAX_MANUAL_SIZE,
    ManualIndexSchema,
    TEMPLATES_DIR,
    TemplateSchema,
    listTemplates,
    storeTemplate,
    type ConfigTemplate,
    PROFILE_FILE_RE,
    VendorMetaSchema,
    analyzeProfileInput,
    commitProfileImport,
    importManual,
    isPdfFile,
    listManuals,
    profileRegistry,
    type Manual,
    type ProfileImportAnalysis,
} from '@core/profiles'
import { listProjectSummaries, readProjectFile, writeProjectFile } from '@core/projects'
import { MAX_ARCHIVE_BYTES, readArchive, resolveInside, type ArchiveFile, type StagedFile } from './archive'
import { writeFileAtomic } from '@core/utils/files'

// =============================================================================
// ОБЩЕЕ
// =============================================================================

export type ArchiveItemStatus = 'new' | 'same' | 'different' | 'exists' | 'conflict' | 'invalid'

export interface ArchiveItem {
    path: string
    kind: 'profile' | 'vendor' | 'asset' | 'manual' | 'template' | 'project'
    /** Ключ профиля или projectId. */
    key: string | null
    name: string | null
    status: ArchiveItemStatus
    message: string | null
    issues: SchemaIssue[]
}

export interface ArchiveSummary {
    items: ArchiveItem[]
    skipped: string[]
    counts: Record<ArchiveItemStatus, number>
    /** Нет ошибок и конфликтов и есть что записывать. */
    canApply: boolean
}

function item(path: string, kind: ArchiveItem['kind'], status: ArchiveItemStatus, extra: Partial<ArchiveItem> = {}): ArchiveItem {
    return { path, kind, key: null, name: null, status, message: null, issues: [], ...extra }
}

function invalid(path: string, kind: ArchiveItem['kind'], message: string, issues: SchemaIssue[] = []): ArchiveItem {
    return item(path, kind, 'invalid', { message, issues })
}

function issuesOf(e: unknown): SchemaIssue[] {
    return isAppError(e) && Array.isArray(e.details) ? (e.details as SchemaIssue[]) : []
}

export function summarize(items: ArchiveItem[], skipped: string[]): ArchiveSummary {
    const counts: Record<ArchiveItemStatus, number> = { new: 0, same: 0, different: 0, exists: 0, conflict: 0, invalid: 0 }
    for (const i of items) counts[i.status]++
    const blocked = counts.invalid > 0 || counts.conflict > 0
    const writable = counts.new + counts.different + counts.exists
    return { items, skipped, counts, canApply: !blocked && writable > 0 }
}

function assertApplicable(items: ArchiveItem[], overwrite: boolean): void {
    const blocking = items.find((i) => i.status === 'invalid' || i.status === 'conflict')
    if (blocking) {
        throw new AppError('conflict', `Импорт невозможен: ${blocking.path} — ${blocking.message ?? 'ошибка'}`, {
            path: blocking.path,
            reason: blocking.status,
        })
    }
    const toOverwrite = items.filter((i) => i.status === 'different' || i.status === 'exists').length
    if (toOverwrite > 0 && !overwrite) {
        throw new AppError('conflict', `Будет перезаписано элементов: ${toOverwrite}. Подтвердите перезапись`, {
            count: toOverwrite,
            reason: 'needs-overwrite',
        })
    }
}

async function compareWithDisk(filePath: string, data: Buffer): Promise<'new' | 'same' | 'different'> {
    try {
        return (await fs.readFile(filePath)).equals(data) ? 'same' : 'different'
    } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return 'new'
        throw e
    }
}

// =============================================================================
// ПРОФИЛИ: profiles/<vendor>/_vendor.json | _vendor.<ext> | <model>/<model>@<ver>.json | <model>/_device.<ext>
//          | <model>/_manuals/index.json + <id>.pdf | <model>/_templates/<id>.json
// =============================================================================

const SEGMENT_RE = /^[a-z0-9-]+$/
const VENDOR_ICON_RE = /^_vendor\.(png|jpg|svg|webp|gif)$/
const DEVICE_IMAGE_RE = /^_device\.(png|jpg|jpeg|svg|webp|gif)$/

const MANUAL_PDF_RE = new RegExp(`^[a-z0-9-]+/[a-z0-9-]+/${MANUALS_DIR}/[0-9a-f-]{36}\\.pdf$`)

interface PlannedProfileItem {
    item: ArchiveItem
    file?: ArchiveFile
    analysis?: ProfileImportAnalysis
    manual?: { code: string; entry: Manual; tempPath: string }
    template?: { code: string; template: ConfigTemplate; replaceId: string | null }
}

export interface ProfilesArchiveAnalysis {
    planned: PlannedProfileItem[]
    skipped: string[]
}

/** PDF руководств распаковываются в stagingDir и при применении переносятся оттуда. */
export async function analyzeProfilesArchive(archivePath: string, stagingDir: string): Promise<ProfilesArchiveAnalysis> {
    await profileRegistry.ensureLoaded()
    const { files, staged, skipped } = await readArchive(archivePath, {
        root: 'profiles',
        large: { match: (p) => MANUAL_PDF_RE.test(p), maxFileBytes: MAX_MANUAL_SIZE, maxTotalBytes: MAX_ARCHIVE_BYTES, stagingDir },
    })
    const root = getProfilesDir()
    const planned: PlannedProfileItem[] = []
    const idByCode = new Map<string, string>()
    const codeById = new Map<string, string>()
    const manualIndexes: ArchiveFile[] = []
    const templateFiles: ArchiveFile[] = []

    for (const file of files) {
        const shown = `profiles/${file.path}`
        const parts = file.path.split('/')
        const name = parts[parts.length - 1]

        if (parts[2] === TEMPLATES_DIR) {
            if (parts.length === 4 && name.endsWith('.json')) templateFiles.push(file)
            else skipped.push(shown)
            continue
        }

        if (parts[2] === MANUALS_DIR) {
            if (parts.length === 4 && name === 'index.json') manualIndexes.push(file)
            else skipped.push(shown)
            continue
        }

        if (!parts.slice(0, -1).every((s) => SEGMENT_RE.test(s))) {
            planned.push({ item: invalid(shown, 'asset', 'Имена папок: только строчные латинские буквы, цифры и дефис'), file })
            continue
        }

        // --- _vendor.json ---
        if (parts.length === 2 && name === '_vendor.json') {
            try {
                const meta = VendorMetaSchema.parse(JSON.parse(file.data.toString('utf-8')))
                if (meta.code !== parts[0]) {
                    planned.push({ item: invalid(shown, 'vendor', `code в _vendor.json должен быть "${parts[0]}"`), file })
                    continue
                }
                const status = await compareWithDisk(resolveInside(root, file.path), file.data)
                planned.push({ item: item(shown, 'vendor', status, { key: parts[0], name: meta.name }), file })
            } catch (e) {
                planned.push({ item: invalid(shown, 'vendor', `Некорректный _vendor.json: ${(e as Error).message}`), file })
            }
            continue
        }

        // --- изображения ---
        if ((parts.length === 2 && VENDOR_ICON_RE.test(name)) || (parts.length === 3 && DEVICE_IMAGE_RE.test(name))) {
            const status = await compareWithDisk(resolveInside(root, file.path), file.data)
            planned.push({ item: item(shown, 'asset', status), file })
            continue
        }

        // --- профиль ---
        if (parts.length === 3 && name.endsWith('.json')) {
            const [vendor, model] = parts
            const m = PROFILE_FILE_RE.exec(name)
            if (!m || m[1] !== model) {
                planned.push({ item: invalid(shown, 'profile', `Имя файла должно быть вида ${model}@<версия>.json`), file })
                continue
            }

            let analysis: ProfileImportAnalysis
            try {
                analysis = analyzeProfileInput(file.data.toString('utf-8'))
            } catch (e) {
                planned.push({ item: invalid(shown, 'profile', (e as Error).message, issuesOf(e)), file })
                continue
            }

            const { profile } = analysis
            if (profile.code !== `${vendor}.${model}` || profile.version !== m[2]) {
                planned.push({
                    item: invalid(shown, 'profile', `Профиль ${analysis.key} лежит не в своей папке или файле`),
                    file,
                })
                continue
            }

            let conflict = analysis.conflicts[0]?.message ?? null
            const otherId = idByCode.get(profile.code)
            const otherCode = codeById.get(profile.id)
            if (!conflict && otherId && otherId !== profile.id) conflict = `В архиве профили ${profile.code} с разными UUID`
            if (!conflict && otherCode && otherCode !== profile.code) conflict = `UUID ${profile.id} в архиве у разных моделей`
            idByCode.set(profile.code, profile.id)
            codeById.set(profile.id, profile.code)

            const status: ArchiveItemStatus = conflict ? 'conflict' : analysis.existing === 'none' ? 'new' : analysis.existing
            planned.push({
                item: item(shown, 'profile', status, {
                    key: analysis.key,
                    name: `${profile.vendor} ${profile.model}`,
                    message: conflict,
                    issues: analysis.warnings,
                }),
                file,
                analysis,
            })
            continue
        }

        skipped.push(shown)
    }

    planned.push(...(await analyzeManuals(manualIndexes, staged, planned, skipped)))
    planned.push(...(await analyzeTemplates(templateFiles, planned)))
    return { planned, skipped }
}

/** Шаблон конфигурации: тот же id — перезапись; другой id с тем же именем — заменяет одноимённый (нужно подтверждение). */
async function analyzeTemplates(files: ArchiveFile[], planned: PlannedProfileItem[]): Promise<PlannedProfileItem[]> {
    const result: PlannedProfileItem[] = []
    const codesInArchive = new Set(
        planned.filter((p) => p.analysis && p.item.status !== 'invalid').map((p) => p.analysis!.profile.code)
    )
    const onDisk = new Map<string, ConfigTemplate[]>()
    for (const file of files) {
        const shown = `profiles/${file.path}`
        const [vendor, model, , name] = file.path.split('/')
        const code = `${vendor}.${model}`
        let template: ConfigTemplate
        try {
            template = TemplateSchema.parse(JSON.parse(file.data.toString('utf-8')))
        } catch (e) {
            result.push({ item: invalid(shown, 'template', `Некорректный шаблон: ${(e as Error).message}`, issuesOf(e)) })
            continue
        }
        const base = { key: code, name: template.name }
        if (name !== `${template.id}.json`) {
            result.push({ item: item(shown, 'template', 'invalid', { ...base, message: 'Имя файла должно совпадать с id шаблона' }) })
            continue
        }
        if (!codesInArchive.has(code) && profileRegistry.getByCode(code).length === 0) {
            result.push({ item: item(shown, 'template', 'invalid', { ...base, message: `Шаблон к модели ${code}, у которой нет профилей` }) })
            continue
        }
        if (!onDisk.has(code)) onDisk.set(code, await listTemplates(code))
        const existing = onDisk.get(code)!
        const sameId = existing.find((t) => t.id === template.id)
        const sameName = existing.find((t) => t.id !== template.id && t.name.trim().toLocaleLowerCase() === template.name.trim().toLocaleLowerCase())
        const status: ArchiveItemStatus = sameName
            ? 'exists'
            : !sameId
              ? 'new'
              : JSON.stringify(sameId) === JSON.stringify(template)
                ? 'same'
                : 'different'
        const message = sameName ? `Заменит шаблон с тем же именем «${sameName.name}»` : null
        result.push({ item: item(shown, 'template', status, { ...base, message }), template: { code, template, replaceId: sameName?.id ?? null } })
    }
    return result
}

/** Элемент — руководство: index.json даёт метаданные, PDF лежит рядом под своим id. */
async function analyzeManuals(
    indexes: ArchiveFile[],
    staged: StagedFile[],
    planned: PlannedProfileItem[],
    skipped: string[]
): Promise<PlannedProfileItem[]> {
    const pdfs = new Map(staged.map((f) => [f.path, f]))
    const used = new Set<string>()
    const result: PlannedProfileItem[] = []
    const codesInArchive = new Set(
        planned.filter((p) => p.analysis && p.item.status !== 'invalid').map((p) => p.analysis!.profile.code)
    )

    for (const file of indexes) {
        const shown = `profiles/${file.path}`
        const [vendor, model] = file.path.split('/')
        const code = `${vendor}.${model}`
        if (!codesInArchive.has(code) && profileRegistry.getByCode(code).length === 0) {
            result.push({ item: invalid(shown, 'manual', `Руководства к модели ${code}, у которой нет профилей`) })
            continue
        }

        let manuals: Manual[]
        try {
            manuals = ManualIndexSchema.parse(JSON.parse(file.data.toString('utf-8'))).manuals
        } catch (e) {
            result.push({ item: invalid(shown, 'manual', `Некорректный index.json: ${(e as Error).message}`, issuesOf(e)) })
            continue
        }

        const onDisk = await listManuals(code)
        for (const manual of manuals) {
            const pdfPath = `${vendor}/${model}/${MANUALS_DIR}/${manual.id}.pdf`
            const shownPdf = `profiles/${pdfPath}`
            const base = { key: code, name: manual.title || manual.fileName }
            const pdf = pdfs.get(pdfPath)
            const problem = !pdf
                ? 'Файла руководства нет в архиве'
                : used.has(pdfPath)
                  ? 'Повторяющийся id руководства'
                  : !(await isPdfFile(pdf.tempPath))
                    ? 'Файл не является PDF'
                    : null
            if (problem || !pdf) {
                result.push({ item: item(shownPdf, 'manual', 'invalid', { ...base, message: problem }) })
                continue
            }
            used.add(pdfPath)

            const entry: Manual = { ...manual, size: pdf.size }
            const current = onDisk.find((m) => m.id === manual.id)
            // shortcut: сравниваются метаданные и размер, а не содержимое (сотни МБ) — замена файла меняет uploadedAt
            const status: ArchiveItemStatus = !current ? 'new' : JSON.stringify(current) === JSON.stringify(entry) ? 'same' : 'different'
            result.push({ item: item(shownPdf, 'manual', status, base), manual: { code, entry, tempPath: pdf.tempPath } })
        }
    }

    for (const f of staged) if (!used.has(f.path)) skipped.push(`profiles/${f.path}`)
    return result
}

export function summarizeProfilesArchive(a: ProfilesArchiveAnalysis): ArchiveSummary {
    return summarize(
        a.planned.map((p) => p.item),
        a.skipped
    )
}

const KIND_ORDER: Record<ArchiveItem['kind'], number> = { vendor: 0, asset: 1, profile: 2, manual: 3, template: 4, project: 5 }

/** Метаданные и изображения пишутся до профилей: ensureVendorMeta не создаст пустой _vendor.json. Руководства — после. */
export async function applyProfilesArchive(
    a: ProfilesArchiveAnalysis,
    options: { overwrite: boolean }
): Promise<{ added: number; overwritten: number; profiles: number }> {
    assertApplicable(
        a.planned.map((p) => p.item),
        options.overwrite
    )

    const root = getProfilesDir()
    let added = 0
    let overwritten = 0
    let profiles = 0

    const ordered = [...a.planned].sort((x, y) => KIND_ORDER[x.item.kind] - KIND_ORDER[y.item.kind])
    for (const p of ordered) {
        if (p.item.status === 'same') continue

        if (p.item.kind === 'profile' && p.analysis) {
            const { written } = await commitProfileImport(p.analysis, { allowOverwrite: options.overwrite })
            if (!written) continue
            profiles++
        } else if (p.manual) {
            await importManual(p.manual.code, p.manual.entry, p.manual.tempPath)
        } else if (p.template) {
            await storeTemplate(p.template.code, p.template.template, p.template.replaceId)
        } else if (p.file) {
            const target = resolveInside(root, p.file.path)
            await writeFileAtomic(target, p.file.data)
            // У модели одно изображение: картинки в других форматах удаляются
            const base = path.basename(target)
            if (DEVICE_IMAGE_RE.test(base)) {
                const dir = path.dirname(target)
                for (const f of await fs.readdir(dir)) {
                    if (f !== base && DEVICE_IMAGE_RE.test(f)) await fs.unlink(path.join(dir, f)).catch(() => undefined)
                }
            }
        }

        if (p.item.status === 'new') added++
        else overwritten++
    }

    await profileRegistry.reload()
    return { added, overwritten, profiles }
}

// =============================================================================
// ПРОЕКТЫ: projects/<имя>.json
// =============================================================================

interface PlannedProjectItem {
    item: ArchiveItem
    project?: Project
    existingFileName: string | null
}

export interface ProjectsArchiveAnalysis {
    planned: PlannedProjectItem[]
    skipped: string[]
}

export async function analyzeProjectsArchive(archivePath: string, openProjectIds: ReadonlySet<string>): Promise<ProjectsArchiveAnalysis> {
    const { files, skipped } = await readArchive(archivePath, { root: 'projects' })
    const summaries = await listProjectSummaries()
    const planned: PlannedProjectItem[] = []
    const seenIds = new Set<string>()
    const seenNames = new Set<string>()

    for (const file of files) {
        const shown = `projects/${file.path}`
        if (file.path.includes('/') || !file.path.endsWith('.json') || file.path.startsWith('_')) {
            skipped.push(shown)
            continue
        }

        let json: unknown
        try {
            json = JSON.parse(file.data.toString('utf-8'))
        } catch (e) {
            planned.push({ item: invalid(shown, 'project', `Некорректный JSON: ${(e as Error).message}`), existingFileName: null })
            continue
        }

        const parsed = parseProjectDocument(json)
        if (!parsed.ok) {
            planned.push({
                item: invalid(shown, 'project', parsed.issues[0]?.message ?? 'Проект не прошёл проверку', parsed.issues),
                existingFileName: null,
            })
            continue
        }

        const project = parsed.project
        const id = project.meta.projectId
        const nameKey = sanitizeFileName(project.meta.name).toLowerCase()
        const base = { key: id, name: project.meta.name }

        const byId = summaries.find((s) => s.projectId === id)
        const byName = summaries.find((s) => s.fileName.toLowerCase() === nameKey && s.projectId !== id)

        let conflict: string | null = null
        if (seenIds.has(id) || seenNames.has(nameKey)) conflict = 'В архиве несколько проектов с одним id или именем'
        else if (openProjectIds.has(id)) conflict = 'Проект сейчас открыт — закройте его перед импортом'
        else if (byName) conflict = `Имя "${project.meta.name}" занято другим проектом`
        seenIds.add(id)
        seenNames.add(nameKey)

        if (conflict) {
            planned.push({ item: item(shown, 'project', 'conflict', { ...base, message: conflict }), existingFileName: null })
            continue
        }

        let status: ArchiveItemStatus = 'new'
        if (byId) {
            status = 'exists'
            try {
                const current = await readProjectFile(byId.fileName)
                if (JSON.stringify(current) === JSON.stringify(project)) status = 'same'
            } catch {
                // старый файл нечитаем — перезапишем
            }
        }
        planned.push({ item: item(shown, 'project', status, base), project, existingFileName: byId?.fileName ?? null })
    }

    return { planned, skipped }
}

export function summarizeProjectsArchive(a: ProjectsArchiveAnalysis): ArchiveSummary {
    return summarize(
        a.planned.map((p) => p.item),
        a.skipped
    )
}

export async function applyProjectsArchive(
    a: ProjectsArchiveAnalysis,
    options: { overwrite: boolean }
): Promise<{ added: number; overwritten: number }> {
    assertApplicable(
        a.planned.map((p) => p.item),
        options.overwrite
    )

    let added = 0
    let overwritten = 0
    for (const p of a.planned) {
        if (!p.project || p.item.status === 'same') continue
        await writeProjectFile(p.project, {
            previousFileName: p.existingFileName,
            create: p.existingFileName === null,
        })
        if (p.item.status === 'new') added++
        else overwritten++
    }
    return { added, overwritten }
}