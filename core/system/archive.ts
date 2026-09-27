import fs from 'node:fs'
import path from 'node:path'
import AdmZip from 'adm-zip'
import { createLogger } from '@core/utils/logger'

const log = createLogger('archive')

// =============================================================================
// ЭКСПОРТ
// =============================================================================

export interface PackDirectoryOptions {
    /** Абсолютный путь к папке, которую пакуем. */
    sourceDir: string
    /** Префикс внутри архива (например, "profiles" или "projects"). */
    rootFolder: string
    /** Имя файла для отчёта (не попадает в архив, только для логов). */
    archiveName: string
}

/**
 * Собирает ZIP-архив с содержимым указанной папки.
 * Внутри архива структура — <rootFolder>/<...исходная структура...>.
 *
 * Пропускает:
 *   - .tmp     (временные файлы от атомарных операций)
 *   - .gitkeep (служебные маркеры)
 */
export function packDirectory(options: PackDirectoryOptions): Buffer {
    const { sourceDir, rootFolder, archiveName } = options

    if (!fs.existsSync(sourceDir)) {
        throw new Error(`Папка не найдена: ${sourceDir}`)
    }

    const zip = new AdmZip()
    addDirectory(zip, sourceDir, rootFolder)

    const buffer = zip.toBuffer()
    log.info(
        `Собран архив ${archiveName}: ${(buffer.length / 1024).toFixed(0)} КБ`
    )
    return buffer
}

function addDirectory(zip: AdmZip, dirPath: string, zipPath: string): void {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true })

    for (const entry of entries) {
        const fullPath = path.join(dirPath, entry.name)
        const entryZipPath = zipPath ? `${zipPath}/${entry.name}` : entry.name

        if (entry.isDirectory()) {
            addDirectory(zip, fullPath, entryZipPath)
        } else if (entry.isFile()) {
            if (entry.name.endsWith('.tmp')) continue
            if (entry.name === '.gitkeep') continue

            zip.addFile(entryZipPath, fs.readFileSync(fullPath))
        }
    }
}

// =============================================================================
// ИМПОРТ
// =============================================================================

export interface UnpackDirectoryResult {
    /** Сколько файлов добавлено (новых). */
    added: number
    /** Сколько файлов перезаписано. */
    overwritten: number
    /** Сколько файлов пропущено (например, служебные). */
    skipped: number
    /** Пути файлов, которые были добавлены. */
    addedFiles: string[]
    /** Пути файлов, которые были перезаписаны. */
    overwrittenFiles: string[]
}

export interface UnpackDirectoryOptions {
    /** Buffer с содержимым ZIP. */
    buffer: Buffer
    /** Абсолютный путь к папке, куда распаковываем. */
    targetDir: string
    /** Ожидаемый префикс внутри архива ("profiles" или "projects"). */
    expectedRoot: string
}

/**
 * Распаковывает ZIP в указанную папку.
 *
 * Ожидаемая структура архива:
 *   <expectedRoot>/<...файлы...>
 *
 * Файлы с совпадающими путями перезаписываются. Новые добавляются.
 * Служебные (.tmp, .gitkeep) пропускаются.
 *
 * Бросает исключение, если архив не содержит expectedRoot.
 */
export function unpackDirectory(
    options: UnpackDirectoryOptions
): UnpackDirectoryResult {
    const { buffer, targetDir, expectedRoot } = options

    const zip = new AdmZip(buffer)
    const entries = zip.getEntries()

    // Нормализуем префикс: должен быть "profiles/" или "projects/"
    const rootPrefix = `${expectedRoot}/`

    // Проверяем, что внутри есть хотя бы один файл с нужным префиксом
    const hasRoot = entries.some((entry) => entry.entryName.startsWith(rootPrefix))
    if (!hasRoot) {
        throw new Error(
            `Архив не содержит папку "${expectedRoot}/". Проверьте, что вы загружаете правильный файл.`
        )
    }

    fs.mkdirSync(targetDir, { recursive: true })

    let added = 0
    let overwritten = 0
    let skipped = 0
    const addedFiles: string[] = []
    const overwrittenFiles: string[] = []

    for (const entry of entries) {
        // Каталоги пропускаем — их создаст mkdir при записи файлов
        if (entry.isDirectory) continue

        if (!entry.entryName.startsWith(rootPrefix)) {
            // Файлы вне нужной папки игнорируем (например, macOS-артефакты __MACOSX/)
            skipped++
            continue
        }

        // Относительный путь внутри целевой папки
        const relativePath = entry.entryName.slice(rootPrefix.length)

        // Пропускаем пустые и служебные
        if (!relativePath) {
            skipped++
            continue
        }

        const baseName = path.basename(relativePath)
        if (baseName.endsWith('.tmp') || baseName === '.gitkeep') {
            skipped++
            continue
        }

        const targetPath = path.join(targetDir, relativePath)
        const targetSubdir = path.dirname(targetPath)

        fs.mkdirSync(targetSubdir, { recursive: true })

        const existed = fs.existsSync(targetPath)

        fs.writeFileSync(targetPath, entry.getData())

        if (existed) {
            overwritten++
            overwrittenFiles.push(relativePath)
        } else {
            added++
            addedFiles.push(relativePath)
        }
    }

    log.info(
        `Распакован архив в ${targetDir}: +${added}, ~${overwritten}, скип ${skipped}`
    )

    return { added, overwritten, skipped, addedFiles, overwrittenFiles }
}

// =============================================================================
// ИМЯ ФАЙЛА ЭКСПОРТА
// =============================================================================

/**
 * Формирует имя архива с датой и временем.
 * Пример: profiles-20260927-1830.zip
 */
export function makeArchiveFileName(prefix: string): string {
    const now = new Date()
    const stamp = [
        now.getFullYear(),
        String(now.getMonth() + 1).padStart(2, '0'),
        String(now.getDate()).padStart(2, '0'),
        '-',
        String(now.getHours()).padStart(2, '0'),
        String(now.getMinutes()).padStart(2, '0'),
    ].join('')

    return `${prefix}-${stamp}.zip`
}