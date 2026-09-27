import {
    ProfileSchema,
    getProfileKey,
    type Profile,
} from '@core/models'
import { ZodError } from 'zod'
import { profileRegistry, type ProfileConflict } from './ProfileRegistry'
import { createLogger } from '@core/utils/logger'
import { ensureVendorMeta } from './VendorMeta'

const log = createLogger('ProfileImporter')

// =============================================================================
// ТИПЫ
// =============================================================================

/** Итог разбора входного JSON. */
export type ParseProfileResult =
    | {
    ok: true
    profile: Profile
    /** Существующий профиль с тем же ключом (если есть). */
    existing: Profile | null
    /** Конфликты с другими профилями. */
    conflicts: ProfileConflict[]
}
    | {
    ok: false
    error: ParseProfileError
}

export interface ParseProfileError {
    /** Тип ошибки. */
    type: 'invalid-json' | 'schema'
    /** Краткое сообщение. */
    message: string
    /** Детали (список ошибок Zod и т.п.). */
    details?: Array<{ path: string; message: string }>
}

/** Итог импорта. */
export type ImportProfileResult =
    | { ok: true; profile: Profile; overwritten: boolean }
    | { ok: false; error: ImportProfileError }

export interface ImportProfileError {
    type:
        | 'invalid-json'
        | 'schema'
        | 'code-conflict'
        | 'needs-overwrite-confirmation'
        | 'save-failed'
    message: string
    details?: Array<{ path: string; message: string }>
    /** Для случая code-conflict — конфликты. */
    conflicts?: ProfileConflict[]
}

export interface ImportProfileOptions {
    /**
     * Если true — разрешена перезапись существующего профиля с тем же ключом.
     * Если false и профиль уже существует — вернётся ошибка
     * 'needs-overwrite-confirmation'.
     */
    allowOverwrite?: boolean
}

// =============================================================================
// РАЗБОР ВХОДНЫХ ДАННЫХ
// =============================================================================

/**
 * Принимает JSON-строку или уже распарсенный объект.
 * Возвращает либо готовый профиль, либо ошибку.
 * Не сохраняет, не проверяет конфликты — только валидирует форму.
 */
export function parseProfile(input: string | unknown): ParseProfileResult {
    // 1. Если передана строка — парсим JSON
    let data: unknown
    if (typeof input === 'string') {
        try {
            data = JSON.parse(input)
        } catch (e) {
            return {
                ok: false,
                error: {
                    type: 'invalid-json',
                    message: `Некорректный JSON: ${(e as Error).message}`,
                },
            }
        }
    } else {
        data = input
    }

    // 2. Валидируем через Zod
    const result = ProfileSchema.safeParse(data)
    if (!result.success) {
        return {
            ok: false,
            error: {
                type: 'schema',
                message: 'Профиль не прошёл валидацию',
                details: formatZodError(result.error),
            },
        }
    }

    const profile = result.data
    const key = getProfileKey(profile)

    // 3. Проверяем, есть ли уже профиль с таким ключом
    const existing = profileRegistry.getByKeySync(key)

    // 4. Проверяем конфликты с другими профилями
    const conflicts = profileRegistry.checkConflicts(profile)

    return { ok: true, profile, existing, conflicts }
}

// =============================================================================
// ИМПОРТ
// =============================================================================

/**
 * Импортирует профиль в каталог.
 *
 * Порядок действий:
 *   1. Разбирает входные данные
 *   2. Проверяет конфликты (code или id)
 *   3. Если профиль уже существует — требует allowOverwrite
 *   4. Сохраняет через profileRegistry.save()
 *
 * Возвращает либо успех, либо ошибку с классификацией.
 */
export async function importProfile(
    input: string | unknown,
    options: ImportProfileOptions = {}
): Promise<ImportProfileResult> {
    await profileRegistry.ensureLoaded()

    // 1. Разбор
    const parsed = parseProfile(input)
    if (!parsed.ok) {
        return { ok: false, error: parsed.error }
    }

    const { profile, existing, conflicts } = parsed

    // 2. Конфликты с другими профилями (не перезапись)
    if (conflicts.length > 0) {
        return {
            ok: false,
            error: {
                type: 'code-conflict',
                message: 'Обнаружены конфликты с существующими профилями',
                conflicts,
            },
        }
    }

    // 3. Профиль уже существует — требуется подтверждение
    if (existing && !options.allowOverwrite) {
        return {
            ok: false,
            error: {
                type: 'needs-overwrite-confirmation',
                message: `Профиль "${getProfileKey(profile)}" уже существует в каталоге. Перезаписать?`,
            },
        }
    }

    // 4. Сохраняем
    try {
        await profileRegistry.save(profile)
        const vendorCode = profile.code.split('.')[0]
        await ensureVendorMeta(vendorCode, profile.vendor)
    } catch (e) {
        log.error('Ошибка сохранения профиля', e)
        return {
            ok: false,
            error: {
                type: 'save-failed',
                message: `Не удалось сохранить профиль: ${(e as Error).message}`,
            },
        }
    }

    const overwritten = existing !== null
    log.info(
        `${overwritten ? 'Перезаписан' : 'Импортирован'} профиль: ${getProfileKey(profile)}`
    )

    return { ok: true, profile, overwritten }
}

// =============================================================================
// ЭКСПОРТ
// =============================================================================

/**
 * Возвращает JSON-строку профиля для сохранения в файл или передачи.
 * Профиль берётся из реестра по ключу.
 *
 * Формат — pretty-print с отступом 2, как принято в конфигах.
 */
export async function exportProfile(key: string): Promise<string> {
    const profile = await profileRegistry.getByKey(key)
    if (!profile) {
        throw new Error(`Профиль не найден: ${key}`)
    }
    return JSON.stringify(profile, null, 2)
}

// =============================================================================
// УТИЛИТЫ
// =============================================================================

function formatZodError(
    error: ZodError
): Array<{ path: string; message: string }> {
    return error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
    }))
}