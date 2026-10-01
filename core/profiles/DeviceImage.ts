import fs from 'node:fs/promises'
import path from 'node:path'
import { AppError } from '@core/models'
import { getDeviceDir } from '@core/config/paths'
import { createLogger } from '@core/utils/logger'

const log = createLogger('DeviceImage')

// =============================================================================
// КОНСТАНТЫ
// =============================================================================

export const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'svg', 'webp', 'gif'] as const
export type ImageExt = (typeof IMAGE_EXTENSIONS)[number]

export const MIME_BY_IMAGE_EXT: Record<ImageExt, string> = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    svg: 'image/svg+xml',
    webp: 'image/webp',
    gif: 'image/gif',
}

const EXT_BY_MIME: Record<string, ImageExt> = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/svg+xml': 'svg',
    'image/webp': 'webp',
    'image/gif': 'gif',
}

export const MAX_DEVICE_IMAGE_SIZE = 1024 * 1024
const BASENAME = '_device'

// =============================================================================
// ТИПЫ
// =============================================================================

export interface DeviceImageInfo {
    filePath: string
    fileName: string
    ext: ImageExt
    /** Время изменения — для ссылок вида ?v=…, чтобы кэш браузера обновлялся после замены. */
    mtimeMs: number
}

export interface SaveImageFile {
    buffer: Buffer
    mimetype: string
}

// =============================================================================
// ЧТЕНИЕ
// =============================================================================

/** null — изображения нет. */
export async function loadDeviceImageInfo(code: string): Promise<DeviceImageInfo | null> {
    const dir = getDeviceDir(code)
    for (const ext of IMAGE_EXTENSIONS) {
        const fileName = `${BASENAME}.${ext}`
        const filePath = path.join(dir, fileName)
        try {
            const stat = await fs.stat(filePath)
            if (stat.isFile()) return { filePath, fileName, ext, mtimeMs: stat.mtimeMs }
        } catch {
            // нет — следующее расширение
        }
    }
    return null
}

// =============================================================================
// ЗАПИСЬ И УДАЛЕНИЕ
// =============================================================================

/** У модели одно изображение: файлы других форматов удаляются. Запись атомарная. */
export async function saveDeviceImage(code: string, file: SaveImageFile): Promise<DeviceImageInfo> {
    const ext = EXT_BY_MIME[file.mimetype]
    if (!ext) throw new AppError('bad-request', `Неподдерживаемый формат: ${file.mimetype || 'неизвестен'}`)
    if (file.buffer.length > MAX_DEVICE_IMAGE_SIZE) {
        throw new AppError('bad-request', `Файл больше ${MAX_DEVICE_IMAGE_SIZE / 1024} КБ`)
    }

    const dir = getDeviceDir(code)
    await fs.mkdir(dir, { recursive: true })

    const fileName = `${BASENAME}.${ext}`
    const filePath = path.join(dir, fileName)
    const tmp = `${filePath}.tmp`
    await fs.writeFile(tmp, file.buffer)
    await fs.rename(tmp, filePath)

    for (const other of IMAGE_EXTENSIONS) {
        if (other === ext) continue
        await fs.unlink(path.join(dir, `${BASENAME}.${other}`)).catch(() => undefined)
    }

    const stat = await fs.stat(filePath)
    log.info(`Сохранено изображение модели: ${code} → ${fileName}`)
    return { filePath, fileName, ext, mtimeMs: stat.mtimeMs }
}

export async function deleteDeviceImage(code: string): Promise<boolean> {
    const dir = getDeviceDir(code)
    let deleted = false
    for (const ext of IMAGE_EXTENSIONS) {
        try {
            await fs.unlink(path.join(dir, `${BASENAME}.${ext}`))
            deleted = true
        } catch {
            // нет такого файла
        }
    }
    if (deleted) log.info(`Удалено изображение модели: ${code}`)
    return deleted
}