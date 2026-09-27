import {
    type Profile,
    makeProfileKey,
    getProfileKey,
} from '@core/models'
import {
    loadAllProfiles,
    loadProfileByKey,
    saveProfile,
    deleteProfile,
    type ProfileLoadError,
} from './ProfileLoader'
import { createLogger } from '@core/utils/logger'

const log = createLogger('ProfileRegistry')

// =============================================================================
// ТИПЫ
// =============================================================================

export interface ReloadResult {
    /** Сколько профилей загружено. */
    loaded: number
    /** Ошибки загрузки отдельных файлов. */
    errors: ProfileLoadError[]
}

export interface ProfileConflict {
    /** Тип конфликта. */
    type: 'code' | 'id'
    /** Ключ нового профиля. */
    newKey: string
    /** Ключ существующего профиля, с которым конфликт. */
    existingKey: string
    /** Сообщение для пользователя. */
    message: string
}

// =============================================================================
// РЕЕСТР
// =============================================================================

class ProfileRegistryImpl {
    /** Все профили по ключу `code@version`. */
    private profiles = new Map<string, Profile>()

    /** Индекс: `id` (UUID) → ключ профиля. Для поиска дублей по UUID. */
    private byId = new Map<string, string>()

    /** Индекс: `code` → список ключей (все версии одного устройства). */
    private byCode = new Map<string, string[]>()

    /** Ошибки последней загрузки. */
    private lastErrors: ProfileLoadError[] = []

    /** Флаг: загружен ли каталог. */
    private loaded = false

    // ===========================================================================
    // ЗАГРУЗКА
    // ===========================================================================

    /**
     * Загружает весь каталог профилей с диска.
     * Перезаписывает текущее состояние реестра.
     *
     * Если каталог уже загружен — старые данные полностью заменяются новыми.
     */
    async reload(): Promise<ReloadResult> {
        const { profiles, errors } = await loadAllProfiles()

        // Сбрасываем индексы
        this.profiles.clear()
        this.byId.clear()
        this.byCode.clear()
        this.lastErrors = errors

        // Заполняем заново
        for (const profile of profiles) {
            const key = getProfileKey(profile)

            // Проверка на дубли по key (не должно случиться, если loadAllProfiles
            // работает корректно, но подстрахуемся)
            if (this.profiles.has(key)) {
                log.warn(`Дубликат ключа профиля: ${key}. Пропущен.`)
                continue
            }

            this.profiles.set(key, profile)
            this.byId.set(profile.id, key)

            const codeKeys = this.byCode.get(profile.code) ?? []
            codeKeys.push(key)
            this.byCode.set(profile.code, codeKeys)
        }

        this.loaded = true
        log.info(`Реестр загружен: ${this.profiles.size} профилей`)

        return {
            loaded: this.profiles.size,
            errors,
        }
    }

    /**
     * Гарантирует, что каталог загружен.
     * Если ещё не загружен — загружает. Идемпотентно.
     */
    async ensureLoaded(): Promise<void> {
        if (!this.loaded) {
            await this.reload()
        }
    }

    // ===========================================================================
    // ЧТЕНИЕ
    // ===========================================================================

    /**
     * Возвращает профиль по ключу `code@version`.
     * Если в реестре нет — пытается загрузить с диска вручную
     * (на случай, если профиль добавлен извне без перезагрузки).
     */
    async getByKey(key: string): Promise<Profile | null> {
        await this.ensureLoaded()

        const cached = this.profiles.get(key)
        if (cached) return cached

        // Пробуем загрузить с диска (вдруг файл появился, но реестр не перезагружался)
        const profile = await loadProfileByKey(key)
        if (profile) {
            // Добавляем в реестр
            this.profiles.set(key, profile)
            this.byId.set(profile.id, key)
            const codeKeys = this.byCode.get(profile.code) ?? []
            codeKeys.push(key)
            this.byCode.set(profile.code, codeKeys)
        }

        return profile
    }

    /**
     * Синхронный доступ без fallback на диск.
     * Возвращает null, если профиля нет в реестре.
     */
    getByKeySync(key: string): Profile | null {
        return this.profiles.get(key) ?? null
    }

    /**
     * Все профили в реестре.
     */
    getAll(): Profile[] {
        return Array.from(this.profiles.values())
    }

    /**
     * Все версии одного устройства по code.
     * Например: getByCode('veda-mc.vf-101') → [1.0.0, 1.1.0, 1.2.0]
     */
    getByCode(code: string): Profile[] {
        const keys = this.byCode.get(code) ?? []
        return keys
            .map((k) => this.profiles.get(k))
            .filter((p): p is Profile => p !== undefined)
    }

    /**
     * Профиль по UUID. Используется редко, но полезно для проверки конфликтов.
     */
    getById(id: string): Profile | null {
        const key = this.byId.get(id)
        if (!key) return null
        return this.profiles.get(key) ?? null
    }

    /**
     * Проверяет существование профиля по ключу.
     */
    has(key: string): boolean {
        return this.profiles.has(key)
    }

    /**
     * Количество профилей в реестре.
     */
    get size(): number {
        return this.profiles.size
    }

    /**
     * Ошибки последней загрузки каталога.
     */
    getErrors(): ProfileLoadError[] {
        return [...this.lastErrors]
    }

    // ===========================================================================
    // ПРОВЕРКА КОНФЛИКТОВ
    // ===========================================================================

    /**
     * Проверяет, можно ли импортировать профиль, не нарушая целостность каталога.
     *
     * Возможные конфликты:
     *   1. Тот же `code@version` уже есть — это перезапись существующего.
     *   2. Тот же `code` с другим `id` — конфликт: два разных профиля
     *      с одинаковым человекочитаемым кодом.
     *   3. Тот же `id` с другим `code` — конфликт: тот же профиль переименован,
     *      но это не поддерживается (id должен быть уникален по смыслу).
     *
     * Возвращает массив конфликтов. Пустой массив — импорт безопасен.
     */
    checkConflicts(profile: Profile): ProfileConflict[] {
        const conflicts: ProfileConflict[] = []
        const newKey = getProfileKey(profile)

        // Конфликт 2: тот же code с другим id
        const sameCodeProfiles = this.getByCode(profile.code)
        for (const existing of sameCodeProfiles) {
            if (existing.id !== profile.id) {
                conflicts.push({
                    type: 'code',
                    newKey,
                    existingKey: getProfileKey(existing),
                    message: `Code "${profile.code}" уже используется профилем с другим UUID (${existing.id}). Автор должен изменить code.`,
                })
            }
        }

        // Конфликт 3: тот же id с другим code
        const sameIdProfile = this.getById(profile.id)
        if (sameIdProfile) {
            const existingKey = getProfileKey(sameIdProfile)
            if (sameIdProfile.code !== profile.code) {
                conflicts.push({
                    type: 'id',
                    newKey,
                    existingKey,
                    message: `UUID ${profile.id} уже используется профилем с code "${sameIdProfile.code}". Это тот же профиль с переименованным code?`,
                })
            }
        }

        return conflicts
    }

    // ===========================================================================
    // ИЗМЕНЕНИЕ
    // ===========================================================================

    /**
     * Сохраняет профиль в каталог и добавляет его в реестр.
     * Перезаписывает существующий, если ключ совпадает.
     *
     * ВАЖНО: перед вызовом нужно проверить конфликты через `checkConflicts`.
     */
    async save(profile: Profile): Promise<void> {
        await saveProfile(profile)
        await this.reload()
    }

    /**
     * Удаляет профиль из каталога и реестра.
     * Возвращает true, если профиль был удалён.
     */
    async remove(key: string): Promise<boolean> {
        const profile = this.profiles.get(key)
        if (!profile) return false

        const deleted = await deleteProfile(profile.code, profile.version)
        if (deleted) {
            await this.reload()
        }
        return deleted
    }
}

// =============================================================================
// СИНГЛТОН
// =============================================================================

/**
 * Единственный экземпляр реестра на всё приложение.
 * В Next.js Route Handlers могут перезагружаться между запросами,
 * поэтому синглтон нужно хранить в globalThis.
 */
const globalForRegistry = globalThis as unknown as {
    __profileRegistry?: ProfileRegistryImpl
}

export const profileRegistry: ProfileRegistryImpl =
    globalForRegistry.__profileRegistry ?? new ProfileRegistryImpl()

if (process.env.NODE_ENV !== 'production') {
    globalForRegistry.__profileRegistry = profileRegistry
}