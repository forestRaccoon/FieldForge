import fs from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
import { LocalizedSchema } from '@core/models'
import { getVendorDir, assertSafeSegment } from '@core/config/paths'
import { createLogger } from '@core/utils/logger'

const log = createLogger('VendorMeta')

const ICON_FILE_RE = /^_vendor\.(png|jpg|svg|webp|gif)$/

export const VendorMetaSchema = z.object({
    code: z.string().regex(/^[a-z0-9-]+$/),
    name: z.string().min(1),
    description: LocalizedSchema.optional(),
    website: z.string().url().optional(),
    icon: z.string().regex(ICON_FILE_RE, 'Иконка должна называться _vendor.<png|jpg|svg|webp|gif>').optional(),
})
export type VendorMeta = z.infer<typeof VendorMetaSchema>

export type VendorMetaState =
    | { state: 'ok'; meta: VendorMeta }
    | { state: 'missing' }
    | { state: 'invalid'; message: string }

const VENDOR_META_FILE = '_vendor.json'
const MAX_ICON_SIZE = 1024 * 1024

const ICON_EXT_BY_MIME: Record<string, string> = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/svg+xml': 'svg',
    'image/webp': 'webp',
    'image/gif': 'gif',
}

export function getVendorMetaPath(vendorCode: string): string {
    return path.join(getVendorDir(vendorCode), VENDOR_META_FILE)
}

export function getVendorIconPath(vendorCode: string, iconFile: string): string {
    if (!ICON_FILE_RE.test(iconFile)) throw new Error(`Недопустимое имя иконки: ${iconFile}`)
    return path.join(getVendorDir(vendorCode), iconFile)
}

export async function readVendorMeta(vendorCode: string): Promise<VendorMetaState> {
    let raw: string
    try {
        raw = await fs.readFile(getVendorMetaPath(vendorCode), 'utf-8')
    } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { state: 'missing' }
        return { state: 'invalid', message: (e as Error).message }
    }
    try {
        const result = VendorMetaSchema.safeParse(JSON.parse(raw))
        if (!result.success) return { state: 'invalid', message: result.error.issues[0]?.message ?? 'Ошибка схемы' }
        return { state: 'ok', meta: result.data }
    } catch (e) {
        return { state: 'invalid', message: `Некорректный JSON: ${(e as Error).message}` }
    }
}

/** null — нет файла или он испорчен. */
export async function loadVendorMeta(vendorCode: string): Promise<VendorMeta | null> {
    const r = await readVendorMeta(vendorCode)
    return r.state === 'ok' ? r.meta : null
}

export async function saveVendorMeta(meta: VendorMeta): Promise<void> {
    const parsed = VendorMetaSchema.parse(meta)
    const dir = getVendorDir(parsed.code)
    await fs.mkdir(dir, { recursive: true })
    const filePath = path.join(dir, VENDOR_META_FILE)
    const tmp = `${filePath}.tmp`
    await fs.writeFile(tmp, JSON.stringify(parsed, null, 2), 'utf-8')
    await fs.rename(tmp, filePath)
    log.info(`Сохранены метаданные вендора: ${parsed.code}`)
}

/** Создаёт минимальный _vendor.json только если файла нет; испорченный не трогает. */
export async function ensureVendorMeta(vendorCode: string, vendorName: string): Promise<void> {
    const current = await readVendorMeta(vendorCode)
    if (current.state === 'ok') return
    if (current.state === 'invalid') {
        log.warn(`_vendor.json вендора ${vendorCode} испорчен и не перезаписывается: ${current.message}`)
        return
    }
    await saveVendorMeta({ code: vendorCode, name: vendorName })
}

export async function saveVendorIcon(vendorCode: string, file: { buffer: Buffer; mimetype: string }): Promise<string> {
    assertSafeSegment(vendorCode, 'код вендора')
    const ext = ICON_EXT_BY_MIME[file.mimetype]
    if (!ext) throw new Error(`Неподдерживаемый формат: ${file.mimetype}`)
    if (file.buffer.length > MAX_ICON_SIZE) {
        throw new Error(`Файл больше ${MAX_ICON_SIZE / 1024} КБ`)
    }

    await fs.mkdir(getVendorDir(vendorCode), { recursive: true })
    const existing = await loadVendorMeta(vendorCode)
    const iconFile = `_vendor.${ext}`

    if (existing?.icon && existing.icon !== iconFile) {
        await fs.unlink(getVendorIconPath(vendorCode, existing.icon)).catch(() => undefined)
    }
    await fs.writeFile(getVendorIconPath(vendorCode, iconFile), file.buffer)
    await saveVendorMeta({ ...(existing ?? { code: vendorCode, name: vendorCode }), icon: iconFile })
    log.info(`Сохранена иконка вендора: ${vendorCode} → ${iconFile}`)
    return iconFile
}

export async function deleteVendorIcon(vendorCode: string): Promise<void> {
    const meta = await loadVendorMeta(vendorCode)
    if (!meta?.icon) return
    await fs.unlink(getVendorIconPath(vendorCode, meta.icon)).catch(() => undefined)
    const { icon: _removed, ...rest } = meta
    await saveVendorMeta(rest)
}

/** ОСТОРОЖНО: удаляет все профили вендора. */
export async function deleteVendorDirectory(vendorCode: string): Promise<boolean> {
    const dir = getVendorDir(vendorCode)
    try {
        await fs.access(dir)
    } catch {
        return false
    }
    await fs.rm(dir, { recursive: true, force: true })
    log.warn(`Удалён вендор со всей папкой: ${vendorCode}`)
    return true
}