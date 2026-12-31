import fs from 'node:fs/promises'
import path from 'node:path'
import { createLogger } from '@core/utils/logger'
import { analyzeProfileInput, commitProfileImport, type ProfileImportAnalysis } from './ProfileImporter'
import { profileRegistry } from './ProfileRegistry'

const log = createLogger('BundledProfiles')

/** Профили-примеры едут с приложением: examples/profiles рядом с сервером (сборка без asar). */
function bundledDir(): string {
    return path.join(process.cwd(), 'examples', 'profiles')
}

export interface BundledProfile {
    key: string
    vendor: string
    model: string
    /** none — в каталоге нет; same — такой же; different — в каталоге другой (обновлён в приложении или изменён вручную). */
    status: ProfileImportAnalysis['existing']
}

/** Разбор каждого примера и сравнение с каталогом по содержимому (версии у примеров не меняются). */
async function analyzeBundled(): Promise<ProfileImportAnalysis[]> {
    await profileRegistry.ensureLoaded()
    let files: string[]
    try {
        files = (await fs.readdir(bundledDir())).filter((f) => f.endsWith('.json'))
    } catch {
        return []
    }
    const out: ProfileImportAnalysis[] = []
    for (const file of files.sort()) {
        try {
            out.push(analyzeProfileInput(await fs.readFile(path.join(bundledDir(), file), 'utf-8')))
        } catch (e) {
            log.warn(`Пример ${file} не прочитан: ${(e as Error).message}`)
        }
    }
    return out
}

export async function listBundledProfiles(): Promise<BundledProfile[]> {
    return (await analyzeBundled()).map((a) => ({ key: a.key, vendor: a.profile.vendor, model: a.profile.model, status: a.existing }))
}

/** Установить или обновить примеры по ключам; шаблоны, руководства и фото модели не затрагиваются. */
export async function installBundledProfiles(keys: readonly string[]): Promise<string[]> {
    const wanted = new Set(keys)
    const written: string[] = []
    for (const analysis of await analyzeBundled()) {
        if (!wanted.has(analysis.key) || analysis.existing === 'same') continue
        await commitProfileImport(analysis, { allowOverwrite: true })
        written.push(analysis.key)
    }
    return written
}
