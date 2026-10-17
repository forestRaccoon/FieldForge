import fs from 'node:fs'
import path from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream as NodeReadableStream } from 'node:stream/web'
import yauzl from 'yauzl'
import yazl from 'yazl'
import { AppError } from '@core/models'
import { getDataDir } from '@core/config/paths'
import { createLogger } from '@core/utils/logger'

const log = createLogger('archive')

/** Архив профилей с руководствами PDF весит гигабайты: он принимается на диск, а не в память. */
export const MAX_ARCHIVE_BYTES = 20 * 1024 * 1024 * 1024

const DEFAULT_MAX_ENTRIES = 5000
const DEFAULT_MAX_TOTAL_BYTES = 200 * 1024 * 1024
const DEFAULT_MAX_FILE_BYTES = 10 * 1024 * 1024

const mb = (bytes: number) => Math.round(bytes / 1024 / 1024)

// =============================================================================
// ЭКСПОРТ
// =============================================================================

export interface PackDirectoryOptions {
    sourceDir: string
    rootFolder: string
    archiveName: string
}

/** Поток ZIP: файлы читаются с диска по мере отправки. PDF не сжимаются — они уже сжаты. */
export function packDirectory(options: PackDirectoryOptions): ReadableStream<Uint8Array> {
    const { sourceDir, rootFolder, archiveName } = options
    if (!fs.existsSync(sourceDir)) throw new AppError('not-found', `Папка не найдена: ${sourceDir}`)

    const zip = new yazl.ZipFile()
    zip.on('error', (e: Error) => (zip.outputStream as Readable).destroy(e))
    const count = addDirectory(zip, sourceDir, rootFolder)
    zip.end()
    log.info(`Архив ${archiveName}: файлов ${count}`)
    return Readable.toWeb(zip.outputStream as Readable) as ReadableStream<Uint8Array>
}

function addDirectory(zip: yazl.ZipFile, dirPath: string, zipPath: string): number {
    let count = 0
    for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
        const fullPath = path.join(dirPath, entry.name)
        const entryZipPath = zipPath ? `${zipPath}/${entry.name}` : entry.name
        if (entry.isDirectory()) count += addDirectory(zip, fullPath, entryZipPath)
        else if (entry.isFile() && !entry.name.endsWith('.tmp') && entry.name !== '.gitkeep') {
            zip.addFile(fullPath, entryZipPath, { compress: !entry.name.endsWith('.pdf') })
            count++
        }
    }
    return count
}

export function makeArchiveFileName(prefix: string): string {
    const now = new Date()
    const p = (n: number) => String(n).padStart(2, '0')
    return `${prefix}-${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}.zip`
}

// =============================================================================
// ПРИЁМ ФАЙЛА
// =============================================================================

/** Тело запроса → файл с пределом размера; при ошибке файл удаляется. */
export async function saveStream(body: ReadableStream<Uint8Array> | null, target: string, maxBytes: number): Promise<number> {
    if (!body) throw new AppError('bad-request', 'Файл не передан')
    let size = 0
    const limit = new Transform({
        transform(chunk: Buffer, _encoding, done) {
            size += chunk.length
            done(size > maxBytes ? new AppError('bad-request', `Файл больше ${mb(maxBytes)} МБ`) : null, chunk)
        },
    })
    try {
        await fs.promises.mkdir(path.dirname(target), { recursive: true })
        await pipeline(Readable.fromWeb(body as unknown as NodeReadableStream<Uint8Array>), limit, fs.createWriteStream(target))
        if (size === 0) throw new AppError('bad-request', 'Файл пустой')
        return size
    } catch (e) {
        await fs.promises.unlink(target).catch(() => undefined)
        throw e
    }
}

/**
 * Архив из тела запроса → временная папка в data/ (тот же диск: распакованные файлы переносятся rename).
 * Папка удаляется после fn вместе со всем, что не было перенесено.
 */
export async function withUploadedArchive<T>(
    body: ReadableStream<Uint8Array> | null,
    fn: (archivePath: string, stagingDir: string) => Promise<T>
): Promise<T> {
    const dir = await fs.promises.mkdtemp(path.join(getDataDir(), '.import-'))
    try {
        const archive = path.join(dir, 'archive.zip')
        await saveStream(body, archive, MAX_ARCHIVE_BYTES)
        return await fn(archive, dir)
    } finally {
        await fs.promises.rm(dir, { recursive: true, force: true })
    }
}

// =============================================================================
// БЕЗОПАСНОЕ ЧТЕНИЕ
// =============================================================================

export interface ArchiveFile {
    /** Путь внутри root, через "/". */
    path: string
    data: Buffer
}

/** Крупный файл, распакованный на диск. */
export interface StagedFile {
    path: string
    tempPath: string
    size: number
}

export interface ReadArchiveOptions {
    root: string
    maxEntries?: number
    maxTotalBytes?: number
    maxFileBytes?: number
    /** Файлы, которые распаковываются в stagingDir, а не в память (руководства PDF), и их пределы. */
    large?: { match: (path: string) => boolean; maxFileBytes: number; maxTotalBytes: number; stagingDir: string }
}

export interface ReadArchiveResult {
    files: ArchiveFile[]
    staged: StagedFile[]
    /** Записи вне root и служебные файлы. */
    skipped: string[]
}

const S_IFMT = 0o170000
const S_IFLNK = 0o120000

function unsafePath(name: string): AppError {
    return new AppError('bad-request', `Недопустимый путь в архиве: ${name}`, { path: name })
}

function corrupt(e: unknown): AppError {
    return e instanceof AppError ? e : new AppError('bad-request', `Повреждённый ZIP-архив: ${(e as Error).message}`)
}

function openZip(archivePath: string): Promise<yauzl.ZipFile> {
    return new Promise((resolve, reject) =>
        yauzl.open(archivePath, { lazyEntries: true, autoClose: false }, (e, zip) => (e ? reject(e) : resolve(zip)))
    )
}

function nextEntry(zip: yauzl.ZipFile): Promise<yauzl.Entry | null> {
    return new Promise((resolve, reject) => {
        const done = (fn: () => void) => () => {
            zip.removeAllListeners('entry').removeAllListeners('end').removeAllListeners('error')
            fn()
        }
        zip.once('entry', (entry: yauzl.Entry) => done(() => resolve(entry))())
        zip.once('end', done(() => resolve(null)))
        zip.once('error', (e: Error) => done(() => reject(corrupt(e)))())
        zip.readEntry()
    })
}

function openEntry(zip: yauzl.ZipFile, entry: yauzl.Entry): Promise<Readable> {
    return new Promise((resolve, reject) => zip.openReadStream(entry, (e, stream) => (e ? reject(corrupt(e)) : resolve(stream))))
}

/**
 * Защита от Zip Slip (../, абсолютные пути, ссылки) и zip-бомб (лимиты на число, размер записи и общий объём).
 * Размер проверяется по заголовку до распаковки, yauzl сверяет его с фактическим.
 */
export async function readArchive(archivePath: string, options: ReadArchiveOptions): Promise<ReadArchiveResult> {
    const maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES
    const maxTotal = options.maxTotalBytes ?? DEFAULT_MAX_TOTAL_BYTES
    const maxFile = options.maxFileBytes ?? DEFAULT_MAX_FILE_BYTES
    const { large } = options

    let zip: yauzl.ZipFile
    try {
        zip = await openZip(archivePath)
    } catch {
        throw new AppError('bad-request', 'Файл не является ZIP-архивом')
    }

    const prefix = `${options.root}/`
    const files: ArchiveFile[] = []
    const staged: StagedFile[] = []
    const skipped: string[] = []
    let hasRoot = false
    let total = 0
    let stagedTotal = 0

    try {
        if (zip.entryCount > maxEntries) {
            throw new AppError('bad-request', `В архиве больше ${maxEntries} записей`, { max: maxEntries })
        }

        for (let entry = await nextEntry(zip); entry; entry = await nextEntry(zip)) {
            const name = entry.fileName.replace(/\\/g, '/')
            if (name.startsWith(prefix)) hasRoot = true
            if (name.endsWith('/')) continue
            if (!name.startsWith(prefix)) {
                skipped.push(name)
                continue
            }

            const rel = name.slice(prefix.length)
            const parts = rel.split('/')
            if (!rel || rel.startsWith('/') || /^[a-zA-Z]:/.test(rel) || parts.some((p) => p === '' || p === '.' || p === '..')) {
                throw unsafePath(name)
            }
            if (((entry.externalFileAttributes >>> 16) & S_IFMT) === S_IFLNK) throw unsafePath(name)

            const base = parts[parts.length - 1]
            if (base.startsWith('.') || base.endsWith('.tmp')) {
                skipped.push(name)
                continue
            }

            const declared = entry.uncompressedSize
            if (large?.match(rel)) {
                if (declared > large.maxFileBytes) {
                    throw new AppError('bad-request', `Файл ${name} больше ${mb(large.maxFileBytes)} МБ`, { path: name })
                }
                stagedTotal += declared
                if (stagedTotal > large.maxTotalBytes) {
                    throw new AppError('bad-request', `Распакованный архив больше ${mb(large.maxTotalBytes)} МБ`)
                }
                const tempPath = path.join(large.stagingDir, `${staged.length}.part`)
                await pipeline(await openEntry(zip, entry), fs.createWriteStream(tempPath)).catch((e) => {
                    throw corrupt(e)
                })
                staged.push({ path: rel, tempPath, size: declared })
                continue
            }

            if (declared > maxFile) {
                throw new AppError('bad-request', `Файл ${name} больше ${mb(maxFile)} МБ`, { path: name })
            }
            if (total + declared > maxTotal) {
                throw new AppError('bad-request', `Распакованный архив больше ${mb(maxTotal)} МБ`)
            }
            const chunks: Buffer[] = []
            try {
                for await (const chunk of await openEntry(zip, entry)) chunks.push(chunk as Buffer)
            } catch (e) {
                throw corrupt(e)
            }
            total += declared
            files.push({ path: rel, data: Buffer.concat(chunks) })
        }
    } finally {
        zip.close()
    }

    if (!hasRoot) {
        throw new AppError('bad-request', `Архив не содержит папку "${options.root}/"`, { root: options.root })
    }
    return { files, staged, skipped }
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