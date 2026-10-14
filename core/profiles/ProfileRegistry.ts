import {
    collectProfileWarnings,
    compareSemver,
    type DeviceCategory,
    getProfileKey,
    type Localized,
    type Profile,
    type Protocol,
    type SchemaIssue,
} from '@core/models'
import { createLogger } from '@core/utils/logger'
import {
    deleteProfileFile,
    loadAllProfiles,
    loadProfileByKey,
    saveProfileDocument,
    type ProfileLoadError,
} from './ProfileLoader'

const log = createLogger('ProfileRegistry')

// =============================================================================
// ТИПЫ
// =============================================================================

export interface ProfileConflict {
    /** code — тот же code с другим id; id — тот же id с другим code. */
    type: 'code' | 'id'
    newKey: string
    existingKey: string
    message: string
}

export interface CatalogVersion {
    key: string
    version: string
    protocols: Protocol[]
    warningCount: number
}

export interface CatalogEntry {
    code: string
    vendorCode: string
    vendor: string
    model: string
    type: Localized
    category: DeviceCategory
    /** От новой к старой. */
    versions: CatalogVersion[]
}

interface Entry {
    profile: Profile
    warnings: SchemaIssue[]
}

// =============================================================================
// РЕЕСТР
// =============================================================================

class ProfileRegistryImpl {
    private entries = new Map<string, Entry>()
    /** UUID профиля → code. Все версии одной модели имеют один id. */
    private codeById = new Map<string, string>()
    private errors: ProfileLoadError[] = []
    private loaded = false
    private loading: Promise<void> | null = null

    // ===========================================================================
    // ЗАГРУЗКА
    // ===========================================================================

    ensureLoaded(): Promise<void> {
        return this.loaded ? Promise.resolve() : this.reload()
    }

    /** Параллельные вызовы ждут одну загрузку. */
    reload(): Promise<void> {
        if (!this.loading) {
            this.loading = this.doReload().finally(() => {
                this.loading = null
            })
        }
        return this.loading
    }

    private async doReload(): Promise<void> {
        const { profiles, errors } = await loadAllProfiles()
        const entries = new Map<string, Entry>()
        const codeById = new Map<string, string>()

        for (const { profile, warnings, filePath } of profiles) {
            const key = getProfileKey(profile)
            const owner = codeById.get(profile.id)
            if (owner && owner !== profile.code) {
                errors.push({
                    filePath,
                    reason: 'schema',
                    message: `UUID ${profile.id} уже используется профилем ${owner}`,
                    issues: [],
                })
                continue
            }
            entries.set(key, { profile, warnings })
            codeById.set(profile.id, profile.code)
        }

        this.entries = entries
        this.codeById = codeById
        this.errors = errors
        this.loaded = true
        log.info(`Реестр загружен: ${entries.size} профилей`)
    }

    // ===========================================================================
    // ЧТЕНИЕ
    // ===========================================================================

    get(key: string): Profile | null {
        return this.entries.get(key)?.profile ?? null
    }

    /** С подгрузкой с диска, если профиль появился в обход реестра. */
    async getOrLoad(key: string): Promise<Profile | null> {
        await this.ensureLoaded()
        const cached = this.get(key)
        if (cached) return cached
        const result = await loadProfileByKey(key)
        if (!result || !result.ok) return null
        this.put(result.loaded.profile, result.loaded.warnings)
        return result.loaded.profile
    }

    getWarnings(key: string): SchemaIssue[] {
        return this.entries.get(key)?.warnings ?? []
    }

    getAll(): Profile[] {
        return Array.from(this.entries.values(), (e) => e.profile)
    }

    /** Все версии модели, от новой к старой. */
    getByCode(code: string): Profile[] {
        return this.getAll()
            .filter((p) => p.code === code)
            .sort((a, b) => compareSemver(b.version, a.version))
    }

    getErrors(): ProfileLoadError[] {
        return [...this.errors]
    }

    get size(): number {
        return this.entries.size
    }

    getCatalog(): CatalogEntry[] {
        const byCode = new Map<string, CatalogEntry>()
        for (const [key, { profile, warnings }] of this.entries) {
            let entry = byCode.get(profile.code)
            if (!entry) {
                entry = {
                    code: profile.code,
                    vendorCode: profile.code.slice(0, profile.code.indexOf('.')),
                    vendor: profile.vendor,
                    model: profile.model,
                    type: profile.type,
                    category: profile.category,
                    versions: [],
                }
                byCode.set(profile.code, entry)
            }
            entry.versions.push({
                key,
                version: profile.version,
                protocols: [...profile.protocols],
                warningCount: warnings.length,
            })
        }
        const result = Array.from(byCode.values())
        for (const e of result) e.versions.sort((a, b) => compareSemver(b.version, a.version))
        return result.sort((a, b) => a.vendor.localeCompare(b.vendor) || a.model.localeCompare(b.model))
    }

    // ===========================================================================
    // КОНФЛИКТЫ
    // ===========================================================================

    checkConflicts(profile: Profile): ProfileConflict[] {
        const conflicts: ProfileConflict[] = []
        const newKey = getProfileKey(profile)

        for (const existing of this.getByCode(profile.code)) {
            if (existing.id !== profile.id) {
                conflicts.push({
                    type: 'code',
                    newKey,
                    existingKey: getProfileKey(existing),
                    message: `Code "${profile.code}" уже используется профилем с другим UUID (${existing.id})`,
                })
                break
            }
        }

        const ownerCode = this.codeById.get(profile.id)
        if (ownerCode && ownerCode !== profile.code) {
            const existing = this.getByCode(ownerCode)[0]
            conflicts.push({
                type: 'id',
                newKey,
                existingKey: existing ? getProfileKey(existing) : ownerCode,
                message: `UUID ${profile.id} уже используется профилем ${ownerCode}`,
            })
        }

        return conflicts
    }

    // ===========================================================================
    // ИЗМЕНЕНИЕ (точечно, без перечитывания каталога)
    // ===========================================================================

    /** Перед вызовом нужно проверить checkConflicts. */
    async save(profile: Profile, document: unknown): Promise<void> {
        await this.ensureLoaded()
        await saveProfileDocument(profile, document)
        this.put(profile, collectProfileWarnings(profile))
    }

    async remove(key: string): Promise<boolean> {
        await this.ensureLoaded()
        const entry = this.entries.get(key)
        if (!entry) return false
        const deleted = await deleteProfileFile(entry.profile.code, entry.profile.version)
        this.entries.delete(key)
        if (this.getByCode(entry.profile.code).length === 0) this.codeById.delete(entry.profile.id)
        return deleted
    }

    private put(profile: Profile, warnings: SchemaIssue[]): void {
        this.entries.set(getProfileKey(profile), { profile, warnings })
        this.codeById.set(profile.id, profile.code)
    }
}

// =============================================================================
// СИНГЛТОН (один на процесс, в том числе в продакшен-сборке)
// =============================================================================

const REGISTRY_KEY = Symbol.for('field-forge.profileRegistry')
const g = globalThis as unknown as { [REGISTRY_KEY]?: ProfileRegistryImpl }

export const profileRegistry: ProfileRegistryImpl = g[REGISTRY_KEY] ?? (g[REGISTRY_KEY] = new ProfileRegistryImpl())