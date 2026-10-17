import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { z } from 'zod'
import { getDataDir } from '@core/config/paths'

// =============================================================================
// НАСТРОЙКИ ПРИЛОЖЕНИЯ (на этом компьютере): data/settings.json
// =============================================================================
//
// Читают и scripts/serve.mjs (адрес прослушивания), и scripts/server.mjs (проверка пароля).

export const AppSettingsSchema = z
    .object({
        /** false — сервер слушает 127.0.0.1 (только этот ПК); true — 0.0.0.0 (вся локальная сеть). */
        networkAccess: z.boolean().default(false),
        /** Пароль для клиентов из сети: scrypt:<соль base64>:<хеш base64>. Проверяет scripts/server.mjs. */
        passwordHash: z.string().nullable().default(null),
    })
    .strict()
export type AppSettings = z.infer<typeof AppSettingsSchema>

const scrypt = promisify(crypto.scrypt) as (password: string, salt: Buffer, length: number) => Promise<Buffer>

export async function hashPassword(password: string): Promise<string> {
    const salt = crypto.randomBytes(16)
    const hash = await scrypt(password, salt, 32)
    return `scrypt:${salt.toString('base64')}:${hash.toString('base64')}`
}

/** Метка, по которой scripts/serve.mjs запускает завершившийся сервер заново. */
export function getRestartMarkerPath(): string {
    return path.join(getDataDir(), '.restart')
}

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
