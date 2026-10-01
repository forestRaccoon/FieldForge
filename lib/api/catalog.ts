import type { Localized, Profile, SchemaIssue, VendorDetails, VendorSummary } from '@core/models'
import type { CatalogEntry, ProfileLoadError } from '@core/profiles'
import type { ArchiveSummary } from '@core/system/archiveImport'
import { api } from './client'
import { downloadFile } from './download'

export type { CatalogEntry, ProfileLoadError, ArchiveSummary }

export type ArchiveKind = 'profiles' | 'projects'

export interface ArchiveApplyResult {
    added: number
    overwritten: number
    profiles?: number
}

export interface ProfileImportResult {
    profile: Profile
    overwritten: boolean
    warnings: SchemaIssue[]
}

export interface VendorMetaInput {
    name: string
    description?: Localized
    website?: string
}

const enc = encodeURIComponent

function fileForm(file: File, extra: Record<string, string> = {}): FormData {
    const form = new FormData()
    form.append('file', file)
    for (const [k, v] of Object.entries(extra)) form.append(k, v)
    return form
}

export const catalogApi = {
    vendors: () => api.get<{ vendors: VendorSummary[]; errors: ProfileLoadError[] }>('/api/profiles/vendors'),
    vendor: (code: string) => api.get<VendorDetails>(`/api/profiles/vendors/${enc(code)}`),
    deleteVendor: (code: string) => api.delete<{ deleted: true }>(`/api/profiles/vendors/${enc(code)}`),
    saveVendorMeta: (code: string, body: VendorMetaInput) =>
        api.put<{ vendor: VendorSummary }>(`/api/profiles/vendors/${enc(code)}/meta`, body),
    uploadVendorIcon: (code: string, file: File) =>
        api.upload<{ iconUrl: string }>(`/api/profiles/vendors/${enc(code)}/icon`, fileForm(file)),
    deleteVendorIcon: (code: string) => api.delete<{ deleted: true }>(`/api/profiles/vendors/${enc(code)}/icon`),

    uploadModelImage: (code: string, file: File) =>
        api.upload<{ imageUrl: string }>(`/api/profiles/models/${enc(code)}/image`, fileForm(file)),
    deleteModelImage: (code: string) => api.delete<{ deleted: boolean }>(`/api/profiles/models/${enc(code)}/image`),

    profiles: () => api.get<{ entries: CatalogEntry[]; errors: ProfileLoadError[] }>('/api/profiles'),
    profile: (key: string) => api.get<{ profile: Profile; warnings: SchemaIssue[] }>(`/api/profiles/${enc(key)}`),
    /** Документ отправляется строкой: на диск попадает ровно то, что прислал автор. */
    importProfile: (document: string, overwrite: boolean) =>
        api.post<ProfileImportResult>('/api/profiles', { profile: document, overwrite }),
    deleteProfile: (key: string) => api.delete<{ deleted: true }>(`/api/profiles/${enc(key)}`),
    exportProfile: (key: string) => downloadFile(`/api/profiles/${enc(key)}/export`, `${key}.json`),

    previewArchive: (kind: ArchiveKind, file: File) =>
        api.upload<ArchiveSummary>(`/api/system/import/${kind}`, fileForm(file, { mode: 'preview' })),
    applyArchive: (kind: ArchiveKind, file: File, overwrite: boolean) =>
        api.upload<ArchiveApplyResult>(
            `/api/system/import/${kind}`,
            fileForm(file, { mode: 'apply', overwrite: overwrite ? 'true' : 'false' })
        ),
}