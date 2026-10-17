import fs from 'node:fs/promises'
import path from 'node:path'
import {
    parseProfileDocument,
    parseProfileKey,
    makeProfileKey,
    type Profile,
    type SchemaIssue,
} from '@core/models'
import { getProfilesDir, getDeviceDir, getProfileFilePath } from '@core/config/paths'
import { createLogger } from '@core/utils/logger'

const log = createLogger('ProfileLoader')

const SEGMENT_RE = /^[a-z0-9-]+$/
/** Имя файла профиля: <model>@<version>.json */
export const PROFILE_FILE_RE = /^([a-z0-9-]+)@(\d+\.\d+\.\d+)\.json$/

// =============================================================================
// ТИПЫ
// =============================================================================

export type ProfileLoadErrorReason = 'read' | 'json' | 'unsupported-version' | 'schema' | 'location'

export interface ProfileLoadError {
    filePath: string
    reason: ProfileLoadErrorReason
    message: string
    issues: SchemaIssue[]
}

export interface LoadedProfile {
    profile: Profile
    warnings: SchemaIssue[]
    filePath: string
}

export interface LoadAllProfilesResult {
    profiles: LoadedProfile[]
    errors: ProfileLoadError[]
}

type LoadFileResult = { ok: true; loaded: LoadedProfile } | { ok: false; error: ProfileLoadError }

function isNotFound(e: unknown): boolean {
    return (e as NodeJS.ErrnoException)?.code === 'ENOENT'
}

function errorOf(filePath: string, reason: ProfileLoadErrorReason, message: string, issues: SchemaIssue[] = []): ProfileLoadError {
    return { filePath, reason, message, issues }
}

async function listSubdirs(dir: string): Promise<string[]> {
    const entries = await fs.readdir(dir, { withFileTypes: true })
    return entries
        .filter((e) => e.isDirectory())
        .map((e) => String(e.name))
        .filter((n) => !n.startsWith('.') && !n.startsWith('_'))
}

// =============================================================================
// ЗАГРУЗКА КАТАЛОГА
// =============================================================================

/**
 * profiles/<vendor>/<model>/<model>@<version>.json
 * Файлы на "_" (_vendor.json, _device.png) и не-JSON пропускаются.
 */
export async function loadAllProfiles(): Promise<LoadAllProfilesResult> {
    const root = getProfilesDir()
    const profiles: LoadedProfile[] = []
    const errors: ProfileLoadError[] = []

    let vendors: string[]
    try {
        vendors = await listSubdirs(root)
    } catch (e) {
        if (isNotFound(e)) {
            log.warn(`Каталог профилей не найден: ${root}`)
            return { profiles, errors }
        }
        errors.push(errorOf(root, 'read', `Не удалось прочитать каталог профилей: ${(e as Error).message}`))
        return { profiles, errors }
    }

    for (const vendor of vendors) {
        const vendorDir = path.join(root, vendor)
        if (!SEGMENT_RE.test(vendor)) {
            errors.push(errorOf(vendorDir, 'location', 'Имя папки вендора: только строчные латинские буквы, цифры и дефис'))
            continue
        }

        let models: string[]
        try {
            models = await listSubdirs(vendorDir)
        } catch (e) {
            errors.push(errorOf(vendorDir, 'read', `Не удалось прочитать папку вендора: ${(e as Error).message}`))
            continue
        }

        for (const model of models) {
            const modelDir = path.join(vendorDir, model)
            if (!SEGMENT_RE.test(model)) {
                errors.push(errorOf(modelDir, 'location', 'Имя папки модели: только строчные латинские буквы, цифры и дефис'))
                continue
            }

            let files: string[]
            try {
                files = await fs.readdir(modelDir)
            } catch (e) {
                errors.push(errorOf(modelDir, 'read', `Не удалось прочитать папку модели: ${(e as Error).message}`))
                continue
            }

            for (const file of files) {
                if (file.startsWith('_') || file.startsWith('.') || !file.endsWith('.json')) continue
                const filePath = path.join(modelDir, file)

                const m = PROFILE_FILE_RE.exec(file)
                if (!m || m[1] !== model) {
                    errors.push(errorOf(filePath, 'location', `Имя файла должно быть вида ${model}@<версия>.json`))
                    continue
                }

                const result = await loadProfileFile(filePath, `${vendor}.${model}`, m[2])
                if (result.ok) profiles.push(result.loaded)
                else errors.push(result.error)
            }
        }
    }

    log.info(`Загружено профилей: ${profiles.length}, ошибок: ${errors.length}`)
    return { profiles, errors }
}

// =============================================================================
// ОДИН ФАЙЛ
// =============================================================================

async function loadProfileFile(filePath: string, expectedCode: string, expectedVersion: string): Promise<LoadFileResult> {
    let raw: string
    try {
        raw = await fs.readFile(filePath, 'utf-8')
    } catch (e) {
        return { ok: false, error: errorOf(filePath, 'read', `Не удалось прочитать файл: ${(e as Error).message}`) }
    }

    let json: unknown
    try {
        json = JSON.parse(raw)
    } catch (e) {
        return { ok: false, error: errorOf(filePath, 'json', `Некорректный JSON: ${(e as Error).message}`) }
    }

    const parsed = parseProfileDocument(json)
    if (!parsed.ok) {
        const message =
            parsed.reason === 'unsupported-version' ? parsed.issues[0].message : 'Профиль не прошёл проверку'
        return { ok: false, error: errorOf(filePath, parsed.reason, message, parsed.issues) }
    }

    const { profile, warnings } = parsed
    if (profile.code !== expectedCode) {
        return {
            ok: false,
            error: errorOf(filePath, 'location', `Профиль лежит в папке ${expectedCode}, но его code = "${profile.code}"`),
        }
    }
    if (profile.version !== expectedVersion) {
        return {
            ok: false,
            error: errorOf(filePath, 'location', `Версия в имени файла ${expectedVersion}, а в профиле ${profile.version}`),
        }
    }

    return { ok: true, loaded: { profile, warnings, filePath } }
}

/** null — файла нет. */
export async function loadProfileByKey(key: string): Promise<LoadFileResult | null> {
    const parsed = parseProfileKey(key)
    if (!parsed) return null
    const filePath = getProfileFilePath(parsed.code, parsed.version)
    try {
        await fs.access(filePath)
    } catch {
        return null
    }
    return loadProfileFile(filePath, parsed.code, parsed.version)
}

// =============================================================================
// ЗАПИСЬ И УДАЛЕНИЕ
// =============================================================================

/**
 * Пишет документ в том виде, как его прислал автор (hex-строки сохраняются).
 * profile нужен только для пути.
 */
export async function saveProfileDocument(profile: Pick<Profile, 'code' | 'version'>, document: unknown): Promise<void> {
    const filePath = getProfileFilePath(profile.code, profile.version)
    await fs.mkdir(path.dirname(filePath), { recursive: true })
    const tmp = `${filePath}.tmp`
    await fs.writeFile(tmp, JSON.stringify(document, null, 2), 'utf-8')
    await fs.rename(tmp, filePath)
    log.info(`Сохранён профиль: ${makeProfileKey(profile.code, profile.version)}`)
}

/** Если в папке модели не осталось версий — папка удаляется вместе с _device.* и руководствами. */
export async function deleteProfileFile(code: string, version: string): Promise<boolean> {
    const filePath = getProfileFilePath(code, version)
    try {
        await fs.unlink(filePath)
    } catch (e) {
        if (isNotFound(e)) return false
        throw e
    }
    log.info(`Удалён профиль: ${makeProfileKey(code, version)}`)

    const dir = getDeviceDir(code)
    try {
        const rest = await fs.readdir(dir)
        if (!rest.some((f) => PROFILE_FILE_RE.test(f))) {
            await fs.rm(dir, { recursive: true, force: true })
            log.info(`Удалена папка модели без версий: ${dir}`)
        }
    } catch {
        // не критично
    }
    return true
}