import fs from 'node:fs/promises'
import path from 'node:path'
import { getDeviceDir } from '@core/config/paths'
import { createLogger } from '@core/utils/logger'

const log = createLogger('DeviceImage')

// =============================================================================
// КОНСТАНТЫ
// =============================================================================

/** Расширения, которые считаются картинками устройства. */
const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'svg', 'webp', 'gif'] as const
type ImageExt = (typeof IMAGE_EXTENSIONS)[number]

/** MIME по расширению — для отдачи через HTTP. */
export const MIME_BY_IMAGE_EXT: Record<string, string> = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    svg: 'image/svg+xml',
    webp: 'image/webp',
    gif: 'image/gif',
}

/** MIME → расширение (для сохранения). */
const EXT_BY_MIME: Record<string, ImageExt> = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/svg+xml': 'svg',
    'image/webp': 'webp',
    'image/gif': 'gif',
}

const MAX_IMAGE_SIZE = 1024 * 1024 // 1 МБ

const IMAGE_BASENAME = '_device'

// =============================================================================
// ТИПЫ
// =============================================================================

export interface DeviceImageInfo {
    /** Полный путь к файлу. */
    filePath: string
    /** Имя файла с расширением: "_device.jpg". */
    fileName: string
    /** Расширение без точки: "jpg". */
    ext: ImageExt
}

// =============================================================================
// ЧТЕНИЕ
// =============================================================================

/**
 * Ищет картинку устройства в его папке. Поддерживаемые расширения
 * перебираются в порядке IMAGE_EXTENSIONS.
 * Возвращает null, если картинки нет.
 */
export async function loadDeviceImageInfo(
    code: string
): Promise<DeviceImageInfo | null> {
    const dir = getDeviceDir(code)

    for (const ext of IMAGE_EXTENSIONS) {
        const fileName = `${IMAGE_BASENAME}.${ext}`
        const filePath = path.join(dir, fileName)
        try {
            await fs.access(filePath)
            return { filePath, fileName, ext }
        } catch {
            // нет — идём дальше
        }
    }

    return null
}

// =============================================================================
// СОХРАНЕНИЕ
// =============================================================================

export interface SaveImageFile {
    buffer: Buffer
    mimetype: string
}

/**
 * Сохраняет картинку устройства. Удаляет старую картинку другого формата,
 * если она была. Возвращает имя сохранённого файла.
 */
export async function saveDeviceImage(
    code: string,
    file: SaveImageFile
): Promise<string> {
    const ext = EXT_BY_MIME[file.mimetype]
    if (!ext) {
        throw new Error(`Неподдерживаемый формат картинки: ${file.mimetype}`)
    }

    if (file.buffer.length > MAX_IMAGE_SIZE) {
        throw new Error(
            `Файл слишком большой: ${(file.buffer.length / 1024).toFixed(0)} КБ, максимум ${MAX_IMAGE_SIZE / 1024} КБ`
        )
    }

    const dir = getDeviceDir(code)
    await fs.mkdir(dir, { recursive: true })

    // Удаляем старую картинку другого расширения
    const existing = await loadDeviceImageInfo(code)
    if (existing && existing.ext !== ext) {
        try {
            await fs.unlink(existing.filePath)
        } catch {
            // нет — не важно
        }
    }

    const fileName = `${IMAGE_BASENAME}.${ext}`
    await fs.writeFile(path.join(dir, fileName), file.buffer)

    log.info(`Сохранена картинка устройства: ${code} → ${fileName}`)
    return fileName
}

// =============================================================================
// УДАЛЕНИЕ
// =============================================================================

export async function deleteDeviceImage(code: string): Promise<boolean> {
    const existing = await loadDeviceImageInfo(code)
    if (!existing) return false

    try {
        await fs.unlink(existing.filePath)
        log.info(`Удалена картинка устройства: ${code}`)
        return true
    } catch {
        return false
    }
}