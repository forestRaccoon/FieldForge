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
// ПУТИ
// =============================================================================

const VENDOR_META_FILE = '_vendor.json'

export function getVendorMetaPath(vendorCode: string): string {
    return path.join(getProfilesDir(), vendorCode, VENDOR_META_FILE)
}

export function getVendorIconPath(vendorCode: string, iconFile: string): string {
    return path.join(getProfilesDir(), vendorCode, iconFile)
}

// =============================================================================
// ЧТЕНИЕ / ЗАПИСЬ
// =============================================================================

/**
 * Загружает метаданные вендора. Возвращает null, если файла нет или он невалиден.
 */
export async function loadVendorMeta(
    vendorCode: string
): Promise<VendorMeta | null> {
    const filePath = getVendorMetaPath(vendorCode)
    try {
        const raw = await fs.readFile(filePath, 'utf-8')
        const parsed = JSON.parse(raw)
        const result = VendorMetaSchema.safeParse(parsed)
        if (!result.success) {
            log.warn(`Некорректный _vendor.json в ${vendorCode}`)
            return null
        }
        return result.data
    } catch {
        return null
    }
}

/**
 * Сохраняет метаданные вендора. Создаёт папку, если её нет.
 */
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