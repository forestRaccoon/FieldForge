import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

// =============================================================================
// БАЗОВЫЕ ПУТИ
// =============================================================================

const APP_NAME = 'field-forge'

function getDefaultDataDir(): string {
    if (process.env.NODE_ENV === 'development') {
        return path.join(process.cwd(), 'data')
    }

    const platform = process.platform
    if (platform === 'win32') {
        const appData = process.env.APPDATA
        if (!appData) {
            return path.join(os.homedir(), 'AppData', 'Roaming', APP_NAME)
        }
        return path.join(appData, APP_NAME)
    }

    if (platform === 'darwin') {
        return path.join(os.homedir(), 'Library', 'Application Support', APP_NAME)
    }

    return path.join(os.homedir(), '.config', APP_NAME)
}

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

export function ensureDataDirs(): void {
    const dirs = [getDataDir(), getProfilesDir(), getProjectsDir()]
    for (const dir of dirs) {
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true })
        }
    }
}

// =============================================================================
// ПРОФИЛИ: пуТИ
// =============================================================================

/**
 * Разбирает code вида "vendor.model" на части.
 * "system-electric.stv630" → { vendor: "system-electric", model: "stv630" }
 */
export function splitProfileCode(code: string): {
    vendor: string
    model: string
} {
    const dotIndex = code.indexOf('.')
    if (dotIndex <= 0) {
        throw new Error(`Некорректный code профиля: "${code}"`)
    }
    return {
        vendor: code.slice(0, dotIndex),
        model: code.slice(dotIndex + 1),
    }
}

/** Папка вендора: profiles/<vendor>/ */
export function getVendorDir(vendorCode: string): string {
    return path.join(getProfilesDir(), vendorCode)
}

/** Папка модели: profiles/<vendor>/<model>/ */
export function getDeviceDir(code: string): string {
    const { vendor, model } = splitProfileCode(code)
    return path.join(getProfilesDir(), vendor, model)
}

/** Путь к файлу профиля в новой структуре: profiles/<vendor>/<model>/<version>.json */
export function getProfileFilePath(code: string, version: string): string {
    const { model } = splitProfileCode(code)
    return path.join(getDeviceDir(code), `${model}@${version}.json`)
}

/** Путь к файлу профиля в старой структуре: profiles/<vendor>/<model>@<version>.json */
export function getLegacyProfileFilePath(
    code: string,
    version: string
): string {
    const { vendor, model } = splitProfileCode(code)
    return path.join(getProfilesDir(), vendor, `${model}@${version}.json`)
}

// =============================================================================
// ПРОЕКТЫ
// =============================================================================

export function getProjectFilePath(projectName: string): string {
    return path.join(getProjectsDir(), `${sanitizeFileName(projectName)}.json`)
}

export function sanitizeFileName(name: string): string {
    return (
        name
            .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
            .replace(/\.+$/, '')
            .trim()
            .slice(0, 200) || 'untitled'
    )
}