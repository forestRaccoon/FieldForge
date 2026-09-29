import fs from 'node:fs/promises'
import path from 'node:path'
import { ZodError } from 'zod'
import {
    ProfileSchema,
    parseProfileKey,
    makeProfileKey,
    type Profile,
} from '@core/models'
import {
    getProfilesDir,
    getProfileFilePath,
    getVendorDir,
} from '@core/config/paths'
import { createLogger } from '@core/utils/logger'

const log = createLogger('ProfileLoader')

// =============================================================================
// ТИПЫ
// =============================================================================

export interface ProfileLoadError {
    filePath: string
    message: string
    details?: unknown
}

export interface LoadAllProfilesResult {
    profiles: Profile[]
    errors: ProfileLoadError[]
}

// =============================================================================
// ЗАГРУЗКА ВСЕХ ПРОФИЛЕЙ
// =============================================================================

/**
 * Загружает все профили из каталога.
 *
 * Структура каталога:
 *   data/profiles/<vendor>/<model>/<version>.json
 *   data/profiles/<vendor>/<model>/_device.<ext>    ← картинка, игнорируется
 *   data/profiles/<vendor>/_vendor.json             ← метаданные, игнорируется
 *   data/profiles/<vendor>/_vendor.<ext>            ← логотип, игнорируется
 *
 * Обход: vendor → model → файлы версий.
 * Всё, что начинается с `_`, пропускается.
 */
export async function loadAllProfiles(): Promise<LoadAllProfilesResult> {
    const profilesDir = getProfilesDir()
    const profiles: Profile[] = []
    const errors: ProfileLoadError[] = []

    if (!(await pathExists(profilesDir))) {
        log.warn(`Каталог профилей не найден: ${profilesDir}`)
        return { profiles, errors }
    }

    // Уровень 1: список вендоров
    let vendorEntries: import('node:fs').Dirent[]
    try {
        vendorEntries = (await fs.readdir(profilesDir, {
            withFileTypes: true,
        })) as import('node:fs').Dirent[]
    } catch (e) {
        errors.push({
            filePath: profilesDir,
            message: `Не удалось прочитать каталог профилей: ${(e as Error).message}`,
        })
        return { profiles, errors }
    }

    const vendors = vendorEntries
        .filter((e) => e.isDirectory())
        .map((e) => String(e.name))

    for (const vendor of vendors) {
        const vendorDir = getVendorDir(vendor)

        // Уровень 2: список моделей внутри вендора
        let modelEntries: import('node:fs').Dirent[]
        try {
            modelEntries = (await fs.readdir(vendorDir, {
                withFileTypes: true,
            })) as import('node:fs').Dirent[]
        } catch (e) {
            errors.push({
                filePath: vendorDir,
                message: `Не удалось прочитать папку вендора: ${(e as Error).message}`,
            })
            continue
        }

        const models = modelEntries
            .filter((e) => e.isDirectory())
            .map((e) => String(e.name))

        for (const model of models) {
            const modelDir = path.join(vendorDir, model)

            // Уровень 3: файлы версий
            let files: string[]
            try {
                files = await fs.readdir(modelDir)
            } catch (e) {
                errors.push({
                    filePath: modelDir,
                    message: `Не удалось прочитать папку модели: ${(e as Error).message}`,
                })
                continue
            }

            const expectedCode = `${vendor}.${model}`

            for (const file of files) {
                if (!file.endsWith('.json')) continue
                if (file.startsWith('_')) continue

                const filePath = path.join(modelDir, file)
                const result = await loadProfileFile(filePath, expectedCode)

                if (result.ok) {
                    profiles.push(result.profile)
                } else {
                    errors.push(result.error)
                }
            }
        }
    }

    log.info(`Загружено профилей: ${profiles.length}, ошибок: ${errors.length}`)
    return { profiles, errors }
}

// =============================================================================
// ЗАГРУЗКА ОДНОГО ФАЙЛА
// =============================================================================

type LoadFileResult =
    | { ok: true; profile: Profile }
    | { ok: false; error: ProfileLoadError }

async function loadProfileFile(
    filePath: string,
    expectedCode: string
): Promise<LoadFileResult> {
    // 1. Читаем
    let raw: string
    try {
        raw = await fs.readFile(filePath, 'utf-8')
    } catch (e) {
        return {
            ok: false,
            error: {
                filePath,
                message: `Не удалось прочитать файл: ${(e as Error).message}`,
            },
        }
    }

    // 2. Парсим JSON
    let json: unknown
    try {
        json = JSON.parse(raw)
    } catch (e) {
        return {
            ok: false,
            error: {
                filePath,
                message: `Некорректный JSON: ${(e as Error).message}`,
            },
        }
    }

    // 3. Валидируем
    const parseResult = ProfileSchema.safeParse(json)
    if (!parseResult.success) {
        return {
            ok: false,
            error: {
                filePath,
                message: 'Профиль не прошёл валидацию',
                details: formatZodError(parseResult.error),
            },
        }
    }

    const profile = parseResult.data

    // 4. Проверяем, что code совпадает с папкой
    if (profile.code !== expectedCode) {
        return {
            ok: false,
            error: {
                filePath,
                message: `Профиль лежит в папке "${expectedCode}", но его code = "${profile.code}"`,
            },
        }
    }

    // 5. Проверяем, что имя файла соответствует одному из допустимых форматов.
    //    Основной формат:  <model>@<version>.json   (например, stv630@1.0.0.json)
    //    Альтернативный:   <version>.json           (например, 1.0.0.json)
    const actualFileName = path.basename(filePath)
    // code = "vendor.model", берём часть после точки — она всегда в нижнем регистре
    const codeModel = profile.code.slice(profile.code.indexOf('.') + 1)
    const expectedPrimary = `${codeModel}@${profile.version}.json`
    const expectedAlternative = `${profile.version}.json`

    if (actualFileName !== expectedPrimary && actualFileName !== expectedAlternative) {
        return {
            ok: false,
            error: {
                filePath,
                message:
                    `Имя файла не совпадает с version. ` +
                    `Ожидалось "${expectedPrimary}" или "${expectedAlternative}", ` +
                    `найдено "${actualFileName}"`,
            },
        }
    }

    return { ok: true, profile }
}

// =============================================================================
// ЗАГРУЗКА ПО КЛЮЧУ
// =============================================================================

export async function loadProfileByKey(key: string): Promise<Profile | null> {
    const parsed = parseProfileKey(key)
    if (!parsed) {
        throw new Error(`Некорректный ключ профиля: "${key}"`)
    }

    const filePath = getProfileFilePath(parsed.code, parsed.version)

    if (!(await pathExists(filePath))) {
        return null
    }

    const result = await loadProfileFile(filePath, parsed.code)

    if (!result.ok) {
        throw new Error(
            `Профиль "${key}" найден, но невалиден: ${result.error.message}`
        )
    }

    return result.profile
}

// =============================================================================
// СОХРАНЕНИЕ
// =============================================================================

export async function saveProfile(profile: Profile): Promise<void> {
    const filePath = getProfileFilePath(profile.code, profile.version)
    const dir = path.dirname(filePath)

    await fs.mkdir(dir, { recursive: true })

    const tmpPath = `${filePath}.tmp`
    const json = JSON.stringify(profile, null, 2)
    await fs.writeFile(tmpPath, json, 'utf-8')
    await fs.rename(tmpPath, filePath)

    log.info(`Сохранён профиль: ${makeProfileKey(profile.code, profile.version)}`)
}

// =============================================================================
// УДАЛЕНИЕ
// =============================================================================

/**
 * Удаляет конкретную версию профиля.
 * Если в папке модели не остаётся ни одного JSON-профиля (картинка — не считается),
 * удаляем папку целиком, чтобы не плодить пустые директории.
 */
export async function deleteProfile(
    code: string,
    version: string
): Promise<boolean> {
    const filePath = getProfileFilePath(code, version)

    if (!(await pathExists(filePath))) {
        return false
    }

    await fs.unlink(filePath)
    log.info(`Удалён профиль: ${makeProfileKey(code, version)}`)

    // Проверяем, остались ли в папке ещё JSON-профили
    const { getDeviceDir } = await import('@core/config/paths')
    const dir = getDeviceDir(code)
    try {
        const files = await fs.readdir(dir)
        const hasProfiles = files.some(
            (f) => f.endsWith('.json') && !f.startsWith('_')
        )
        if (!hasProfiles) {
            // Папка без профилей — удаляем целиком (вместе с _device.*)
            await fs.rm(dir, { recursive: true, force: true })
            log.info(`Удалена папка модели без профилей: ${dir}`)
        }
    } catch {
        // не критично
    }

    return true
}

// =============================================================================
// ПРОВЕРКА СУЩЕСТВОВАНИЯ
// =============================================================================

export async function profileExists(
    code: string,
    version: string
): Promise<boolean> {
    const filePath = getProfileFilePath(code, version)
    return pathExists(filePath)
}

// =============================================================================
// УТИЛИТЫ
// =============================================================================

async function pathExists(filePath: string): Promise<boolean> {
    try {
        await fs.access(filePath)
        return true
    } catch {
        return false
    }
}

function formatZodError(
    error: ZodError
): Array<{ path: string; message: string }> {
    return error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
    }))
}