import fs from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
import { getDataDir } from '@core/config/paths'

// =============================================================================
// НАСТРОЙКИ ПРИЛОЖЕНИЯ (на этом компьютере): data/settings.json
// =============================================================================
//
// Читает и scripts/serve.mjs — при запуске, чтобы выбрать адрес прослушивания.

export const AppSettingsSchema = z
    .object({
        /** false — сервер слушает 127.0.0.1 (только этот ПК); true — 0.0.0.0 (вся локальная сеть). */
        networkAccess: z.boolean().default(false),
    })
    .strict()
export type AppSettings = z.infer<typeof AppSettingsSchema>

/** Код завершения, по которому scripts/serve.mjs запускает сервер заново. */
export const RESTART_EXIT_CODE = 75

function settingsPath(): string {
    return path.join(getDataDir(), 'settings.json')
}

export async function readAppSettings(): Promise<AppSettings> {
    try {
        return AppSettingsSchema.parse(JSON.parse(await fs.readFile(settingsPath(), 'utf-8')))
    } catch {
        return AppSettingsSchema.parse({})
    }
}

export async function writeAppSettings(settings: AppSettings): Promise<void> {
    await fs.mkdir(getDataDir(), { recursive: true })
    const tmp = `${settingsPath()}.tmp`
    await fs.writeFile(tmp, JSON.stringify(settings, null, 4))
    await fs.rename(tmp, settingsPath())
}

/** Как сервер запущен сейчас: через scripts/serve.mjs и с каким адресом. */
export function getRunningAccess(): { launcher: boolean; networkAccess: boolean } {
    return { launcher: process.env.FIELDFORGE_LAUNCHER === '1', networkAccess: process.env.FIELDFORGE_NETWORK === '1' }
}
