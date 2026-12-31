import type { Localized, Profile, SchemaIssue, VendorDetails, VendorSummary } from '@core/models'
import type { BundledProfile, CatalogEntry, ConfigTemplate, Manual, ProfileLoadError } from '@core/profiles'
import type { ArchiveSummary } from '@core/system/archiveImport'
import type { ProfileCheckStreamEvent } from '@core/runtime/profileCheck'
import { api, postStream, sendFile } from './client'
import { downloadFile } from './download'

export type { BundledProfile, CatalogEntry, ConfigTemplate, Manual, ProfileLoadError, ArchiveSummary }

export interface TemplateInput {
    name: string
    description?: string
    profileVersion: string
    values: Record<string, number | string>
    overwrite?: boolean
}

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

export interface ManualMetaInput {
    title?: string
    fromVersion?: string | null
    toVersion?: string | null
}

function dropEmpty(meta: ManualMetaInput): Record<string, string> {
    return Object.fromEntries(Object.entries(meta).filter((e): e is [string, string] => typeof e[1] === 'string' && e[1] !== ''))
}

/** Тип файла из ОС бывает пустым или octet-stream. */
function asZip(file: File): Blob {
    return file.slice(0, file.size, 'application/zip')
}

function fileForm(file: File, extra: Record<string, string> = {}): FormData {
    const form = new FormData()
    form.append('file', file)
    for (const [k, v] of Object.entries(extra)) form.append(k, v)
    return form
}

export const catalogApi = {
    /** Профили-примеры приложения и их состояние в каталоге. */
    bundled: () => api.get<{ profiles: BundledProfile[] }>('/api/profiles/bundled'),
    installBundled: (keys: string[]) => api.post<{ written: string[] }>('/api/profiles/bundled', { keys }),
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

    templates: (code: string) => api.get<{ templates: ConfigTemplate[] }>(`/api/profiles/models/${enc(code)}/templates`),
    saveTemplate: (code: string, input: TemplateInput) =>
        api.post<{ template: ConfigTemplate }>(`/api/profiles/models/${enc(code)}/templates`, input),
    updateTemplate: (code: string, id: string, meta: { name?: string; description?: string }) =>
        api.patch<{ template: ConfigTemplate }>(`/api/profiles/models/${enc(code)}/templates/${id}`, meta),
    deleteTemplate: (code: string, id: string) => api.delete<{ deleted: true }>(`/api/profiles/models/${enc(code)}/templates/${id}`),
    importTemplate: (code: string, file: unknown, overwrite: boolean) =>
        api.post<{ template: ConfigTemplate }>(`/api/profiles/models/${enc(code)}/templates/import`, { file, overwrite }),
    templateDownloadUrl: (code: string, id: string) => `/api/profiles/models/${enc(code)}/templates/${id}?download`,

    manuals: (code: string) => api.get<{ manuals: Manual[] }>(`/api/profiles/models/${enc(code)}/manuals`),
    uploadManual: (code: string, file: File, meta: ManualMetaInput, onProgress?: (f: number) => void) => {
        const q = new URLSearchParams({ fileName: file.name, ...dropEmpty(meta) })
        return sendFile<{ manual: Manual }>('POST', `/api/profiles/models/${enc(code)}/manuals?${q}`, file, onProgress)
    },
    replaceManual: (code: string, id: string, file: File, onProgress?: (f: number) => void) =>
        sendFile<{ manual: Manual }>(
            'PUT',
            `/api/profiles/models/${enc(code)}/manuals/${id}?${new URLSearchParams({ fileName: file.name })}`,
            file,
            onProgress
        ),
    updateManual: (code: string, id: string, meta: ManualMetaInput) =>
        api.patch<{ manual: Manual }>(`/api/profiles/models/${enc(code)}/manuals/${id}`, meta),
    deleteManual: (code: string, id: string) => api.delete<{ deleted: true }>(`/api/profiles/models/${enc(code)}/manuals/${id}`),
    /** Просмотр в браузере (inline) или скачивание (?download). */
    manualUrl: (code: string, id: string, download = false) =>
        `/api/profiles/models/${enc(code)}/manuals/${id}${download ? '?download=1' : ''}`,

    profiles: () => api.get<{ entries: CatalogEntry[]; errors: ProfileLoadError[] }>('/api/profiles'),
    profile: (key: string) => api.get<{ profile: Profile; warnings: SchemaIssue[] }>(`/api/profiles/${enc(key)}`),
    /** Проверка профиля на приводе без проекта: поток прогресса и итог; отмена — abort() у signal. */
    checkProfile: (
        key: string,
        request: { environment: Record<string, unknown>; address: Record<string, unknown> },
        onEvent: (event: ProfileCheckStreamEvent) => void,
        signal?: AbortSignal
    ) => postStream<ProfileCheckStreamEvent>(`/api/profiles/${enc(key)}/check`, request, onEvent, signal),
    /** Документ отправляется строкой: на диск попадает ровно то, что прислал автор. */
    importProfile: (document: string, overwrite: boolean) =>
        api.post<ProfileImportResult>('/api/profiles', { profile: document, overwrite }),
    deleteProfile: (key: string) => api.delete<{ deleted: true }>(`/api/profiles/${enc(key)}`),
    exportProfile: (key: string) => downloadFile(`/api/profiles/${enc(key)}/export`, `${key}.json`),

    // Архив — телом запроса: с руководствами PDF он весит гигабайты
    previewArchive: (kind: ArchiveKind, file: File) =>
        sendFile<ArchiveSummary>('POST', `/api/system/import/${kind}?mode=preview`, asZip(file)),
    applyArchive: (kind: ArchiveKind, file: File, overwrite: boolean) =>
        sendFile<ArchiveApplyResult>('POST', `/api/system/import/${kind}?mode=apply&overwrite=${overwrite}`, asZip(file)),
}