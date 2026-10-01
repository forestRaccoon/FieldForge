import fs from 'node:fs'
import path from 'node:path'
import AdmZip from 'adm-zip'
import { AppError } from '@core/models'
import { createLogger } from '@core/utils/logger'

const log = createLogger('archive')

export const MAX_ARCHIVE_BYTES = 50 * 1024 * 1024

const DEFAULT_MAX_ENTRIES = 5000
const DEFAULT_MAX_TOTAL_BYTES = 200 * 1024 * 1024
const DEFAULT_MAX_FILE_BYTES = 10 * 1024 * 1024

// =============================================================================
// ЭКСПОРТ (без изменений)
// =============================================================================

export interface PackDirectoryOptions {
    sourceDir: string
    rootFolder: string
    archiveName: string
}

export function packDirectory(options: PackDirectoryOptions): Buffer {
    const { sourceDir, rootFolder, archiveName } = options
    if (!fs.existsSync(sourceDir)) throw new AppError('not-found', `Папка не найдена: ${sourceDir}`)

    const zip = new AdmZip()
    addDirectory(zip, sourceDir, rootFolder)
    const buffer = zip.toBuffer()
    log.info(`Собран архив ${archiveName}: ${(buffer.length / 1024).toFixed(0)} КБ`)
    return buffer
}

function addDirectory(zip: AdmZip, dirPath: string, zipPath: string): void {
    for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
        const fullPath = path.join(dirPath, entry.name)
        const entryZipPath = zipPath ? `${zipPath}/${entry.name}` : entry.name
        if (entry.isDirectory()) addDirectory(zip, fullPath, entryZipPath)
        else if (entry.isFile() && !entry.name.endsWith('.tmp') && entry.name !== '.gitkeep') {
            zip.addFile(entryZipPath, fs.readFileSync(fullPath))
        }
    }
}

export function makeArchiveFileName(prefix: string): string {
    const now = new Date()
    const p = (n: number) => String(n).padStart(2, '0')
    return `${prefix}-${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}.zip`
}

// =============================================================================
// БЕЗОПАСНОЕ ЧТЕНИЕ (в память, без записи на диск)
// =============================================================================

export interface ArchiveFile {
    /** Путь внутри root, через "/". */
    path: string
    data: Buffer
}

export interface ReadArchiveOptions {
    root: string
    maxEntries?: number
    maxTotalBytes?: number
    maxFileBytes?: number
}

export interface ReadArchiveResult {
    files: ArchiveFile[]
    /** Записи вне root и служебные файлы. */
    skipped: string[]
}

const S_IFMT = 0o170000
const S_IFLNK = 0o120000

function unsafePath(name: string): AppError {
    return new AppError('bad-request', `Недопустимый путь в архиве: ${name}`, { path: name })
}

/**
 * Защита от Zip Slip (../, абсолютные пути, ссылки) и zip-бомб (лимиты на число, размер записи и общий объём).
 * Размер проверяется по заголовку до распаковки и по факту после.
 */
export function readArchive(buffer: Buffer, options: ReadArchiveOptions): ReadArchiveResult {
    const maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES
    const maxTotal = options.maxTotalBytes ?? DEFAULT_MAX_TOTAL_BYTES
    const maxFile = options.maxFileBytes ?? DEFAULT_MAX_FILE_BYTES

    let zip: AdmZip
    try {
        zip = new AdmZip(buffer)
    } catch {
        throw new AppError('bad-request', 'Файл не является ZIP-архивом')
    }

    const entries = zip.getEntries()
    if (entries.length > maxEntries) {
        throw new AppError('bad-request', `В архиве больше ${maxEntries} записей`, { max: maxEntries })
    }

    const prefix = `${options.root}/`
    const files: ArchiveFile[] = []
    const skipped: string[] = []
    let hasRoot = false
    let total = 0

    for (const entry of entries) {
        const name = entry.entryName.replace(/\\/g, '/')
        if (name.startsWith(prefix)) hasRoot = true
        if (entry.isDirectory) continue
        if (!name.startsWith(prefix)) {
            skipped.push(name)
            continue
        }

        const rel = name.slice(prefix.length)
        const parts = rel.split('/')
        if (!rel || rel.startsWith('/') || /^[a-zA-Z]:/.test(rel) || parts.some((p) => p === '' || p === '.' || p === '..')) {
            throw unsafePath(name)
        }
        if (((entry.attr >>> 16) & S_IFMT) === S_IFLNK) throw unsafePath(name)

        const base = parts[parts.length - 1]
        if (base.startsWith('.') || base.endsWith('.tmp')) {
            skipped.push(name)
            continue
        }

        const declared = entry.header.size
        if (declared > maxFile) {
            throw new AppError('bad-request', `Файл ${name} больше ${maxFile / 1024 / 1024} МБ`, { path: name })
        }
        if (total + declared > maxTotal) {
            throw new AppError('bad-request', `Распакованный архив больше ${maxTotal / 1024 / 1024} МБ`)
        }

        const data = entry.getData()
        if (data.length !== declared) throw new AppError('bad-request', `Повреждённая запись архива: ${name}`, { path: name })
        total += data.length
        files.push({ path: rel, data })
    }

    if (!hasRoot) {
        throw new AppError('bad-request', `Архив не содержит папку "${options.root}/"`, { root: options.root })
    }
    return { files, skipped }
}

// =============================================================================
// ЗАПИСЬ
// =============================================================================

/** Абсолютный путь внутри baseDir; выход за пределы — ошибка. */
export function resolveInside(baseDir: string, relative: string): string {
    const base = path.resolve(baseDir)
    const target = path.resolve(base, ...relative.split('/'))
    if (target !== base && !target.startsWith(base + path.sep)) throw unsafePath(relative)
    return target
}

export async function writeFileAtomic(filePath: string, data: Buffer): Promise<void> {
    await fs.promises.mkdir(path.dirname(filePath), { recursive: true })
    const tmp = `${filePath}.tmp`
    await fs.promises.writeFile(tmp, data)
    await fs.promises.rename(tmp, filePath)
}