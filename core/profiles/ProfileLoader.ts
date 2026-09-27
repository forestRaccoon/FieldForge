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
    /** Путь к файлу, который не удалось загрузить. */
    filePath: string
    /** Краткое сообщение об ошибке. */
    message: string
    /** Детали (ошибки Zod, стек и т.п.). */
    details?: unknown
}

export interface LoadAllProfilesResult {
    /** Успешно загруженные и провалидированные профили. */
    profiles: Profile[]
    /** Файлы, которые не удалось загрузить (невалидные, битые, с ошибками чтения). */
    errors: ProfileLoadError[]
}

// =============================================================================
// ЧТЕНИЕ ВСЕХ ПРОФИЛЕЙ
// =============================================================================

/**
 * Загружает все профили из каталога `data/profiles/`.
 *
 * Структура каталога:
 *   data/profiles/<vendor>/<model>@<version>.json
 *   data/profiles/<vendor>/_vendor.json      ← служебный файл, игнорируется
 *
 * Для каждого файла:
 *   1. Читает содержимое
 *   2. Парсит JSON
 *   3. Валидирует через ProfileSchema
 *   4. Проверяет, что `code` и `version` из JSON соответствуют пути к файлу
 *
 * Ошибки отдельных файлов не прерывают загрузку остальных — они попадают
 * в `errors`, а валидные профили в `profiles`.
 */
export async function loadAllProfiles(): Promise<LoadAllProfilesResult> {
    const profilesDir = getProfilesDir()
    const profiles: Profile[] = []
    const errors: ProfileLoadError[] = []

    // Проверяем, существует ли каталог
    if (!(await pathExists(profilesDir))) {
        log.warn(`Каталог профилей не найден: ${profilesDir}`)
        return { profiles, errors }
    }

    // Читаем список вендоров (подпапки первого уровня)
    // Читаем список вендоров (подпапки первого уровня)
    let vendorEntries: Array<{ name: string | Buffer; isDirectory(): boolean }>
    try {
        const raw = await fs.readdir(profilesDir, { withFileTypes: true })
        vendorEntries = raw.map((e) => ({
            name: String(e.name),
            isDirectory: () => e.isDirectory(),
        }))
    } catch (e) {
        errors.push({
            filePath: profilesDir,
            message: `Не удалось прочитать каталог профилей: ${(e as Error).message}`,
        })
        return { profiles, errors }
    }

    const vendors: string[] = vendorEntries
        .filter((e) => e.isDirectory())
        .map((e) => String(e.name))

    for (const vendor of vendors) {
        const vendorDir = getVendorDir(vendor)

        let files: string[]
        try {
            files = await fs.readdir(vendorDir)
        } catch (e) {
            errors.push({
                filePath: vendorDir,
                message: `Не удалось прочитать папку вендора: ${(e as Error).message}`,
            })
            continue
        }

        for (const file of files) {
            if (!file.endsWith('.json')) continue
            // Пропускаем служебные файлы вендора (_vendor.json и прочие с подчёркиванием)
            if (file.startsWith('_')) continue

            const filePath = path.join(vendorDir, file)
            const result = await loadProfileFile(filePath, vendor)

            if (result.ok) {
                profiles.push(result.profile)
            } else {
                errors.push(result.error)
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

/**
 * Загружает и валидирует один файл профиля.
 * Проверяет, что code@version из JSON совпадает с тем, что ожидается по пути.
 */
async function loadProfileFile(
    filePath: string,
    expectedVendor: string
): Promise<LoadFileResult> {
    // 1. Читаем файл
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

    // 3. Валидируем через Zod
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

    // 4. Проверяем, что code@version соответствует расположению файла
    const expectedFileName = path.basename(filePath, '.json')

    const codeParts = profile.code.split('.')
    const vendorFromCode = codeParts[0]
    const modelFromCode = codeParts.slice(1).join('.')

    if (vendorFromCode !== expectedVendor) {
        return {
            ok: false,
            error: {
                filePath,
                message: `Профиль лежит в папке "${expectedVendor}", но его code начинается с "${vendorFromCode}"`,
            },
        }
    }

    const expectedFileNameFromCode = `${modelFromCode}@${profile.version}`
    if (expectedFileName !== expectedFileNameFromCode) {
        return {
            ok: false,
            error: {
                filePath,
                message: `Имя файла не совпадает с code@version профиля. Ожидалось "${expectedFileNameFromCode}.json", найдено "${expectedFileName}.json"`,
            },
        }
    }

    return { ok: true, profile }
}

// =============================================================================
// ЗАГРУЗКА ПО КЛЮЧУ
// =============================================================================

/**
 * Загружает один профиль по ключу `code@version`.
 * Возвращает null, если файл не найден.
 * Бросает исключение, если файл есть, но невалиден.
 */
export async function loadProfileByKey(key: string): Promise<Profile | null> {
    const parsed = parseProfileKey(key)
    if (!parsed) {
        throw new Error(`Некорректный ключ профиля: "${key}"`)
    }

    const filePath = getProfileFilePath(parsed.code, parsed.version)

    if (!(await pathExists(filePath))) {
        return null
    }

    const vendor = parsed.code.split('.')[0]
    const result = await loadProfileFile(filePath, vendor)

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

/**
 * Сохраняет профиль в каталог.
 * Создаёт папку вендора, если её нет.
 * Перезаписывает файл, если он уже существует (это ответственность вызывающего кода —
 * обычно перед сохранением проверяют, что профиль новый или что пользователь подтвердил перезапись).
 */
export async function saveProfile(profile: Profile): Promise<void> {
    const filePath = getProfileFilePath(profile.code, profile.version)
    const dir = path.dirname(filePath)

    // Создаём папку вендора, если её нет
    await fs.mkdir(dir, { recursive: true })

    // Атомарная запись: сначала во временный файл, потом переименование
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
 * Удаляет профиль из каталога.
 * Возвращает true, если файл был удалён, false — если его не было.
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

/**
 * Преобразует ZodError в структурированный список для отображения в UI.
 */
function formatZodError(
    error: ZodError
): Array<{ path: string; message: string }> {
    return error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
    }))
}