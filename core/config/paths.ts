import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

// =============================================================================
// БАЗОВЫЕ ПУТИ
// =============================================================================

const APP_NAME = 'field-forge'

/**
 * Дефолтный путь к папке данных, если ничего не задано.
 * В dev-режиме — ./data относительно корня проекта.
 * В production — системная папка пользователя.
 */
function getDefaultDataDir(): string {
    if (process.env.NODE_ENV === 'development') {
        return path.join(process.cwd(), 'data')
    }

    // Production: системная папка пользователя
    const platform = process.platform
    if (platform === 'win32') {
        // Windows: %APPDATA%\field-forge
        const appData = process.env.APPDATA
        if (!appData) {
            // Редкий случай: APPDATA не установлен. Используем home-папку.
            return path.join(os.homedir(), 'AppData', 'Roaming', APP_NAME)
        }
        return path.join(appData, APP_NAME)
    }

    if (platform === 'darwin') {
        // macOS: ~/Library/Application Support/field-forge
        return path.join(os.homedir(), 'Library', 'Application Support', APP_NAME)
    }

    // Linux и всё остальное: ~/.config/field-forge
    return path.join(os.homedir(), '.config', APP_NAME)
}

/**
 * Корневая папка данных.
 *
 * Приоритет:
 *   1. Переопределение из настроек UI (передаётся явно, если нужно)
 *   2. Переменная окружения DATA_DIR
 *   3. Дефолт по NODE_ENV
 *
 * Если UI-переопределение активно, вызывающий код должен сам передать
 * соответствующий путь. Эта функция возвращает базовое значение.
 */
export function getDataDir(): string {
    if (process.env.DATA_DIR) {
        return path.resolve(process.env.DATA_DIR)
    }
    return getDefaultDataDir()
}

// =============================================================================
// ПОДПАПКИ
// =============================================================================

export function getProfilesDir(): string {
    return path.join(getDataDir(), 'profiles')
}

export function getProjectsDir(): string {
    return path.join(getDataDir(), 'projects')
}

// =============================================================================
// ИНИЦИАЛИЗАЦИЯ
// =============================================================================

/**
 * Создаёт папки data/, profiles/, projects/, если их нет.
 * Идемпотентно — можно вызывать сколько угодно раз.
 * Вызывается при старте приложения.
 */
export function ensureDataDirs(): void {
    const dirs = [getDataDir(), getProfilesDir(), getProjectsDir()]
    for (const dir of dirs) {
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true })
        }
    }
}

// =============================================================================
// ПУТИ К ПРОФИЛЯМ
// =============================================================================

/**
 * Путь к папке конкретного вендора внутри profiles/.
 * Вендор — первая часть `code` до точки: "veda-mc.vf-101" → "veda-mc".
 */
export function getVendorDir(vendorCode: string): string {
    return path.join(getProfilesDir(), vendorCode)
}

/**
 * Путь к файлу профиля в каталоге.
 * Ключ профиля: "veda-mc.vf-101@1.0.0"
 * Путь:        data/profiles/veda-mc/vf-101@1.0.0.json
 */
export function getProfileFilePath(code: string, version: string): string {
    const dotIndex = code.indexOf('.')
    if (dotIndex <= 0) {
        throw new Error(`Некорректный code профиля: "${code}"`)
    }

    const vendor = code.slice(0, dotIndex)
    const model = code.slice(dotIndex + 1)

    return path.join(getProfilesDir(), vendor, `${model}@${version}.json`)
}

// =============================================================================
// ПУТИ К ПРОЕКТАМ
// =============================================================================

/**
 * Путь к файлу проекта.
 * Имя файла = имя проекта + .json.
 *
 * Внимание: имена файлов должны быть валидными для ОС.
 * Санитизация — ответственность вызывающего кода (см. sanitizeFileName).
 */
export function getProjectFilePath(projectName: string): string {
    return path.join(getProjectsDir(), `${sanitizeFileName(projectName)}.json`)
}

/**
 * Санитизирует строку для использования как имя файла.
 * Убирает символы, недопустимые в Windows/Linux/macOS.
 */
export function sanitizeFileName(name: string): string {
    return name
            .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_') // запрещённые в Windows + control
            .replace(/\.+$/, '')                     // не заканчивать на точки
            .trim()
            .slice(0, 200)                           // ограничение длины
        || 'untitled'
}