import type { ByteOrder, ParameterValue, Project, SectionName } from '@core/models'
import type {
    AddDeviceRequest,
    ConnectionInfo,
    DevicePatch,
    IdentifyResponse,
    MetaPatch,
    ReadResponse,
    RuntimeSnapshot,
    ScanStreamEvent,
    WatchTarget,
    WriteResponse,
} from '@core/runtime/types'
import { api, postStream } from './client'

const R = '/api/runtime'

export type ReadTarget = { section: SectionName } | { keys: string[] }

/** Команды к открытому проекту. Изменения затем приходят и через поток событий. */
export const runtimeApi = {
    snapshot: () => api.get<{ snapshot: RuntimeSnapshot | null }>(R),
    open: (projectId: string) => api.post<RuntimeSnapshot>(`${R}/open`, { projectId }),
    close: () => api.post<{ closed: true }>(`${R}/close`),

    connect: () => api.post<{ connection: ConnectionInfo }>(`${R}/connect`),
    disconnect: () => api.post<{ connection: ConnectionInfo }>(`${R}/disconnect`),
    save: () => api.post<{ fileName: string }>(`${R}/save`),

    updateMeta: (patch: MetaPatch) => api.patch<{ project: Project }>(`${R}/meta`, patch),
    /** Окружение целиком без id. */
    updateEnvironment: (environment: Record<string, unknown>) =>
        api.patch<{ project: Project }>(`${R}/environment`, environment),
    applyLinkPatch: () => api.post<{ project: Project }>(`${R}/environment/pending-patch`),
    discardLinkPatch: () => api.delete<{ discarded: true }>(`${R}/environment/pending-patch`),

    addDevices: (devices: AddDeviceRequest[]) => api.post<{ deviceIds: string[] }>(`${R}/devices`, { devices }),
    patchDevice: (deviceId: string, patch: DevicePatch) =>
        api.patch<{ project: Project }>(`${R}/devices/${deviceId}`, patch),
    removeDevice: (deviceId: string) => api.delete<{ project: Project }>(`${R}/devices/${deviceId}`),
    assignProfile: (deviceId: string, profileRef: string | null) =>
        api.put<{ project: Project }>(`${R}/devices/${deviceId}/profile`, { profileRef }),
    /** null — вернуть порядок байт из профиля. */
    setByteOrder: (deviceId: string, byteOrder: ByteOrder | null) =>
        api.put<{ project: Project }>(`${R}/devices/${deviceId}/byte-order`, { byteOrder }),

    read: (deviceId: string, target: ReadTarget, signal?: AbortSignal) =>
        api.post<ReadResponse>(`${R}/devices/${deviceId}/read`, target, { signal }),
    write: (deviceId: string, values: Record<string, ParameterValue>, force = false) =>
        api.post<WriteResponse>(`${R}/devices/${deviceId}/write`, { values, force }),
    identify: (deviceId: string, signal?: AbortSignal) =>
        api.post<IdentifyResponse>(`${R}/devices/${deviceId}/identify`, {}, { signal }),

    setWatch: (target: WatchTarget) => api.put<{ watch: WatchTarget }>(`${R}/watch`, target),
    clearWatch: () => api.delete<{ watch: null }>(`${R}/watch`),

    /** Поток событий сканирования; отмена — abort() у signal. */
    scan: (request: Record<string, unknown>, onEvent: (event: ScanStreamEvent) => void, signal?: AbortSignal) =>
        postStream<ScanStreamEvent>(`${R}/scan`, request, onEvent, signal),
}