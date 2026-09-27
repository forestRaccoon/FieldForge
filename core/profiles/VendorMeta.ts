import fs from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
import { LocalizedSchema } from '@core/models'
import { getProfilesDir } from '@core/config/paths'
import { createLogger } from '@core/utils/logger'

const log = createLogger('VendorMeta')

// =============================================================================
// СХЕМА
// =============================================================================

export const VendorMetaSchema = z.object({
    code: z.string().min(1),
    name: z.string().min(1),
    description: LocalizedSchema.optional(),
    website: z.string().url().optional(),
    icon: z.string().min(1).optional(),
})

export type VendorMeta = z.infer<typeof VendorMetaSchema>

// =============================================================================
// КОНСТАНТЫ
// =============================================================================

const VENDOR_META_FILE = '_vendor.json'

const ICON_EXT_BY_MIME: Record<string, string> = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/svg+xml': 'svg',
    'image/webp': 'webp',
    'image/gif': 'gif',
}

const MAX_ICON_SIZE = 1024 * 1024 // 1 МБ

// =============================================================================
// ПУТИ
// =============================================================================

export function getVendorMetaPath(vendorCode: string): string {
    return path.join(getProfilesDir(), vendorCode, VENDOR_META_FILE)
}

export function getVendorIconPath(vendorCode: string, iconFile: string): string {
    return path.join(getProfilesDir(), vendorCode, iconFile)
}

// =============================================================================
// ЧТЕНИЕ / ЗАПИСЬ
// =============================================================================

export async function loadVendorMeta(
    vendorCode: string
): Promise<VendorMeta | null> {
    const filePath = getVendorMetaPath(vendorCode)
    try {
        const raw = await fs.readFile(filePath, 'utf-8')
        const result = VendorMetaSchema.safeParse(JSON.parse(raw))
        return result.success ? result.data : null
    } catch {
        return null
    }
}

export async function saveVendorMeta(meta: VendorMeta): Promise<void> {
    const dir = path.join(getProfilesDir(), meta.code)
    await fs.mkdir(dir, { recursive: true })

    const filePath = path.join(dir, VENDOR_META_FILE)
    const tmp = `${filePath}.tmp`
    await fs.writeFile(tmp, JSON.stringify(meta, null, 2), 'utf-8')
    await fs.rename(tmp, filePath)

    log.info(`Сохранены метаданные вендора: ${meta.code}`)
}

/**
 * Создаёт минимальный _vendor.json, если его нет.
 * Используется при импорте первого профиля вендора.
 */
export async function ensureVendorMeta(
    vendorCode: string,
    vendorName: string
): Promise<void> {
    const existing = await loadVendorMeta(vendorCode)
    if (existing) return

    await saveVendorMeta({
        code: vendorCode,
        name: vendorName,
    })
    log.info(`Создан _vendor.json для вендора ${vendorCode}`)
}

// =============================================================================
// ИКОНКА
// =============================================================================

/**
 * Сохраняет иконку вендора. Перезаписывает предыдущую (в т.ч. удаляет файл
 * старого формата, если расширение изменилось).
 *
 * Возвращает имя файла (например, "_vendor.png").
 */
export async function saveVendorIcon(
    vendorCode: string,
    file: { buffer: Buffer; mimetype: string }
): Promise<string> {
    const ext = ICON_EXT_BY_MIME[file.mimetype]
    if (!ext) {
        throw new Error(`Неподдерживаемый формат: ${file.mimetype}`)
    }
    if (file.buffer.length > MAX_ICON_SIZE) {
        throw new Error(
            `Файл слишком большой: ${(file.buffer.length / 1024).toFixed(0)} КБ, максимум ${MAX_ICON_SIZE / 1024} КБ`
        )
    }

    const dir = path.join(getProfilesDir(), vendorCode)
    await fs.mkdir(dir, { recursive: true })

    // Удаляем старую иконку, если она была в другом формате
    const existing = await loadVendorMeta(vendorCode)
    if (existing?.icon) {
        const oldExt = path.extname(existing.icon).toLowerCase()
        const newExt = `.${ext}`
        if (oldExt !== newExt) {
            try {
                await fs.unlink(getVendorIconPath(vendorCode, existing.icon))
            } catch {
                // уже нет — не важно
            }
        }
    }

    const iconFileName = `_vendor.${ext}`
    await fs.writeFile(getVendorIconPath(vendorCode, iconFileName), file.buffer)

    // Обновляем метаданные
    const meta = existing ?? { code: vendorCode, name: vendorCode }
    await saveVendorMeta({ ...meta, icon: iconFileName })

    log.info(`Сохранена иконка вендора: ${vendorCode} → ${iconFileName}`)
    return iconFileName
}

/**
 * Удаляет иконку вендора.
 */
export async function deleteVendorIcon(vendorCode: string): Promise<void> {
    const meta = await loadVendorMeta(vendorCode)
    if (!meta?.icon) return

    try {
        await fs.unlink(getVendorIconPath(vendorCode, meta.icon))
    } catch {
        // нет файла — ничего
    }

    const { icon: _removed, ...rest } = meta
    await saveVendorMeta(rest as VendorMeta)
    log.info(`Удалена иконка вендора: ${vendorCode}`)
}

// =============================================================================
// УДАЛЕНИЕ ВЕНДОРА
// =============================================================================

/**
 * Удаляет всю папку вендора вместе со всеми профилями, _vendor.json и иконкой.
 * Возвращает true, если папка была удалена, false — если её не было.
 *
 * ОСТОРОЖНО: операция необратима, все профили вендора будут потеряны.
 */
export async function deleteVendorDirectory(
    vendorCode: string
): Promise<boolean> {
    const dir = path.join(getProfilesDir(), vendorCode)

    try {
        await fs.access(dir)
    } catch {
        return false
    }

    await fs.rm(dir, { recursive: true, force: true })
    log.warn(`Удалён вендор со всей папкой: ${vendorCode}`)
    return true
}