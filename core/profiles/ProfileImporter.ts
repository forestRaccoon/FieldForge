import {
    AppError,
    getProfileKey,
    parseProfileDocument,
    type Profile,
    type SchemaIssue,
} from '@core/models'
import { createLogger } from '@core/utils/logger'
import { profileRegistry, type ProfileConflict } from './ProfileRegistry'
import { ensureVendorMeta } from './VendorMeta'

const log = createLogger('ProfileImporter')

export interface ProfileImportAnalysis {
    key: string
    profile: Profile
    /** Документ как прислан — он и записывается на диск. */
    document: unknown
    warnings: SchemaIssue[]
    /** none — нового ключа нет; same — такой же профиль уже есть; different — есть, но отличается. */
    existing: 'none' | 'same' | 'different'
    conflicts: ProfileConflict[]
}

/** Разбор и проверка без записи. Реестр должен быть загружен. Бросает AppError. */
export function analyzeProfileInput(input: unknown): ProfileImportAnalysis {
    let document: unknown = input
    if (typeof input === 'string') {
        try {
            document = JSON.parse(input)
        } catch (e) {
            throw new AppError('bad-request', `Некорректный JSON: ${(e as Error).message}`)
        }
    }

    const parsed = parseProfileDocument(document)
    if (!parsed.ok) {
        if (parsed.reason === 'unsupported-version') {
            throw new AppError('unsupported-format', parsed.issues[0].message, { version: parsed.version }, parsed.issues)
        }
        throw new AppError('schema', 'Профиль не прошёл проверку', {}, parsed.issues)
    }

    const key = getProfileKey(parsed.profile)
    const current = profileRegistry.get(key)
    const existing = !current ? 'none' : JSON.stringify(current) === JSON.stringify(parsed.profile) ? 'same' : 'different'

    return {
        key,
        profile: parsed.profile,
        document,
        warnings: parsed.warnings,
        existing,
        conflicts: profileRegistry.checkConflicts(parsed.profile),
    }
}

/** Сохраняет проанализированный профиль. Бросает AppError при конфликте. */
export async function commitProfileImport(
    analysis: ProfileImportAnalysis,
    options: { allowOverwrite?: boolean } = {}
): Promise<{ written: boolean }> {
    if (analysis.conflicts.length > 0) {
        throw new AppError('profile-conflict', analysis.conflicts[0].message, { key: analysis.key }, analysis.conflicts)
    }
    if (analysis.existing === 'same') return { written: false }
    if (analysis.existing === 'different' && !options.allowOverwrite) {
        throw new AppError('profile-exists', `Профиль ${analysis.key} уже есть в каталоге`, { key: analysis.key })
    }

    await profileRegistry.save(analysis.profile, analysis.document)
    const vendorCode = analysis.profile.code.slice(0, analysis.profile.code.indexOf('.'))
    await ensureVendorMeta(vendorCode, analysis.profile.vendor)
    log.info(`${analysis.existing === 'different' ? 'Перезаписан' : 'Импортирован'} профиль ${analysis.key}`)
    return { written: true }
}

export async function importProfile(
    input: unknown,
    options: { allowOverwrite?: boolean } = {}
): Promise<{ profile: Profile; overwritten: boolean; warnings: SchemaIssue[] }> {
    await profileRegistry.ensureLoaded()
    const analysis = analyzeProfileInput(input)
    await commitProfileImport(analysis, options)
    return { profile: analysis.profile, overwritten: analysis.existing === 'different', warnings: analysis.warnings }
}

export async function exportProfile(key: string): Promise<string> {
    const profile = await profileRegistry.getOrLoad(key)
    if (!profile) throw new AppError('profile-not-found', `Профиль не найден: ${key}`, { key })
    return JSON.stringify(profile, null, 2)
}