import type { VendorModelInfo, VendorSummary } from '@core/models'
import { getVendorIconPath, loadDeviceImageInfo, readVendorMeta, type CatalogEntry } from '@core/profiles'
import { fileVersion } from './files'

export function groupByVendor(entries: CatalogEntry[]): Map<string, CatalogEntry[]> {
    const groups = new Map<string, CatalogEntry[]>()
    for (const e of entries) {
        const list = groups.get(e.vendorCode) ?? []
        list.push(e)
        groups.set(e.vendorCode, list)
    }
    return groups
}

export async function describeVendor(code: string, entries: CatalogEntry[]): Promise<VendorSummary> {
    const meta = await readVendorMeta(code)
    const m = meta.state === 'ok' ? meta.meta : null
    const iconUrl = m?.icon
        ? `/api/profiles/vendors/${code}/icon?v=${await fileVersion(getVendorIconPath(code, m.icon))}`
        : null

    let versionsCount = 0
    let warningCount = 0
    for (const e of entries) {
        for (const v of e.versions) {
            versionsCount++
            warningCount += v.warningCount
        }
    }

    return {
        code,
        name: m?.name ?? entries[0]?.vendor ?? code,
        description: m?.description,
        website: m?.website,
        iconUrl,
        modelsCount: entries.length,
        versionsCount,
        warningCount,
        metaProblem: meta.state === 'invalid' ? meta.message : null,
    }
}

export async function describeModel(entry: CatalogEntry): Promise<VendorModelInfo> {
    const image = await loadDeviceImageInfo(entry.code)
    return {
        code: entry.code,
        vendor: entry.vendor,
        model: entry.model,
        type: entry.type,
        imageUrl: image
            ? `/api/profiles/models/${encodeURIComponent(entry.code)}/image?v=${Math.floor(image.mtimeMs)}`
            : null,
        versions: entry.versions.map((v) => ({ ...v, protocols: [...v.protocols] })),
    }
}