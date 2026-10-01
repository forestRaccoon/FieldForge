import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { AppError } from '@core/models'

// =============================================================================
// БАЗОВЫЕ ПУТИ
// =============================================================================

const APP_NAME = 'field-forge'

function getDefaultDataDir(): string {
    if (process.env.NODE_ENV === 'development') return path.join(process.cwd(), 'data')
    if (process.platform === 'win32') {
        return path.join(process.env.APPDATA ?? path.join(os.homedir(), 'AppData', 'Roaming'), APP_NAME)
    }
    if (process.platform === 'darwin') {
        return path.join(os.homedir(), 'Library', 'Application Support', APP_NAME)
    }
    return path.join(os.homedir(), '.config', APP_NAME)
}

export function getDataDir(): string {
    return process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : getDefaultDataDir()
}

export function getProfilesDir(): string {
    return path.join(getDataDir(), 'profiles')
}

export function getProjectsDir(): string {
    return path.join(getDataDir(), 'projects')
}

export function ensureDataDirs(): void {
    for (const dir of [getDataDir(), getProfilesDir(), getProjectsDir()]) {
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
    }
}

// =============================================================================
// ПРОФИЛИ
// =============================================================================

const SEGMENT_RE = /^[a-z0-9-]+$/
const VERSION_RE = /^\d+\.\d+\.\d+$/

/** Защита от выхода за пределы каталога: в путь попадают только [a-z0-9-]. */
export function assertSafeSegment(value: string, what: string): string {
    if (!SEGMENT_RE.test(value)) {
        throw new AppError('bad-request', `Недопустимый ${what}: "${value}"`, { value })
    }
    return value
}

/** "system-electric.stv630" → { vendor, model } */
export function splitProfileCode(code: string): { vendor: string; model: string } {
    const dot = code.indexOf('.')
    if (dot <= 0) throw new AppError('bad-request', `Некорректный code профиля: "${code}"`, { code })
    return {
        vendor: assertSafeSegment(code.slice(0, dot), 'код вендора'),
        model: assertSafeSegment(code.slice(dot + 1), 'код модели'),
    }
}

/** profiles/<vendor>/ */
export function getVendorDir(vendorCode: string): string {
    return path.join(getProfilesDir(), assertSafeSegment(vendorCode, 'код вендора'))
}

/** profiles/<vendor>/<model>/ */
export function getDeviceDir(code: string): string {
    const { vendor, model } = splitProfileCode(code)
    return path.join(getProfilesDir(), vendor, model)
}

/** <model>@<version>.json — единственный допустимый формат имени. */
export function getProfileFileName(code: string, version: string): string {
    if (!VERSION_RE.test(version)) throw new AppError('bad-request', `Некорректная версия: "${version}"`, { version })
    return `${splitProfileCode(code).model}@${version}.json`
}

export function getProfileFilePath(code: string, version: string): string {
    return path.join(getDeviceDir(code), getProfileFileName(code, version))
}

// =============================================================================
// ПРОЕКТЫ
// =============================================================================

export const PROJECT_FILE_EXT = '.json'

export function sanitizeFileName(name: string): string {
    return (
        name
            .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
            .replace(/\.+$/, '')
            .trim()
            .slice(0, 200) || 'untitled'
    )
}

/** Путь к файлу проекта по имени без расширения. */
export function getProjectFilePath(fileName: string): string {
    if (!fileName || fileName === '.' || fileName === '..' || path.basename(fileName) !== fileName) {
        throw new AppError('bad-request', `Недопустимое имя файла проекта: "${fileName}"`, { fileName })
    }
    return path.join(getProjectsDir(), `${fileName}${PROJECT_FILE_EXT}`)
}