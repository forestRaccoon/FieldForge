import type { ByteOrder, ParameterValue, Project, SectionName } from '@core/models'
import type { WriteJournalEntry } from '@core/projects/WriteJournal'
import type {
    AddDeviceRequest,
    CanvasPatch,
    PasteRequest,
    RemoveNodesRequest,
    ConnectionInfo,
    DetectStreamEvent,
    OpenProjectSummary,
    DevicePatch,
    IdentifyResponse,
    MetaPatch,
    ReadResponse,
    RuntimeSnapshot,
    ScanStreamEvent,
    SimulateRequest,
    WatchTarget,
    WireRequest,
    WriteResponse,
} from '@core/runtime/types'
import { api, postStream } from './client'

const R = '/api/runtime'

/** background — фоновое чтение (сверка при подключении): уступает действиям пользователя и опросу. */
export type ReadTarget = ({ section: SectionName } | { keys: string[] }) & { background?: boolean }

/** Команды к открытому проекту. Изменения затем приходят и через поток событий. */
export const runtimeApi = {
    /** Все открытые проекты (сводка); projectId у команд ниже — проект в фоне, не текущей вкладки. */
    openProjects: () => api.get<{ open: OpenProjectSummary[] }>(R),
    open: (projectId: string) => api.post<RuntimeSnapshot>(`${R}/open`, { projectId }),
    close: (projectId?: string) => api.post<{ closed: true }>(`${R}/close`, {}, { projectId }),

    /** environmentId — одна линия; без него — все. takeover — забрать порт линии у другого открытого проекта. */
    connect: (environmentId?: string, takeover?: boolean) =>
        api.post<{ connections: Record<string, ConnectionInfo> }>(`${R}/connect`, { environmentId, takeover }),
    disconnect: (environmentId?: string) =>
        api.post<{ connections: Record<string, ConnectionInfo> }>(`${R}/disconnect`, { environmentId }),
    /** Имитаторы вместо оборудования для всего проекта. */
    setSimulation: (enabled: boolean) => api.post<RuntimeSnapshot>(`${R}/simulation`, { enabled }),
    /** Имитатор устройства: «работа» и «авария» или показание. */
    simulate: (deviceId: string, request: SimulateRequest) => api.post<ReadResponse>(`${R}/devices/${deviceId}/simulate`, request),
    resetDiagnostics: (environmentId: string) => api.post<{ reset: true }>(`${R}/diagnostics/reset`, { environmentId }),
    journal: () => api.get<{ entries: WriteJournalEntry[] }>(`${R}/journal`),
    save: (projectId?: string) => api.post<{ fileName: string }>(`${R}/save`, {}, { projectId }),
    undo: () => api.post<{ project: Project }>(`${R}/undo`),
    redo: () => api.post<{ project: Project }>(`${R}/redo`),

    updateMeta: (patch: MetaPatch) => api.patch<{ project: Project }>(`${R}/meta`, patch),
    /** Окружение целиком без id. */
    addEnvironment: (environment: Record<string, unknown>) =>
        api.post<{ project: Project; environmentId: string }>(`${R}/environments`, environment),
    updateEnvironment: (environmentId: string, environment: Record<string, unknown>) =>
        api.patch<{ project: Project }>(`${R}/environments/${environmentId}`, environment),
    removeEnvironment: (environmentId: string) => api.delete<{ project: Project }>(`${R}/environments/${environmentId}`),
    applyLinkPatch: () => api.post<{ project: Project }>(`${R}/environment/pending-patch`),
    discardLinkPatch: () => api.delete<{ discarded: true }>(`${R}/environment/pending-patch`),

    addDevices: (devices: AddDeviceRequest[]) => api.post<{ deviceIds: string[] }>(`${R}/devices`, { devices }),
    patchDevice: (deviceId: string, patch: DevicePatch) =>
        api.patch<{ project: Project }>(`${R}/devices/${deviceId}`, patch),
    removeDevice: (deviceId: string) => api.delete<{ project: Project }>(`${R}/devices/${deviceId}`),
    detachDevice: (deviceId: string) => api.post<{ project: Project }>(`${R}/devices/${deviceId}/detach`),

    addWire: (wire: WireRequest) => api.post<{ project: Project }>(`${R}/wires`, wire),
    removeWire: (wireId: string) => api.delete<{ project: Project }>(`${R}/wires/${wireId}`),
    updateCanvas: (patch: CanvasPatch) => api.patch<{ project: Project }>(`${R}/canvas`, patch),
    paste: (request: PasteRequest) =>
        api.post<{ project: Project; deviceIds: string[]; noteIds: string[] }>(`${R}/paste`, request),
    removeNodes: (request: RemoveNodesRequest) => api.post<{ project: Project }>(`${R}/canvas/remove`, request),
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
    scan: (
        environmentId: string,
        request: Record<string, unknown>,
        onEvent: (event: ScanStreamEvent) => void,
        signal?: AbortSignal
    ) => postStream<ScanStreamEvent>(`${R}/scan?environmentId=${environmentId}`, request, onEvent, signal),

    /** Скорость и формат линии Modbus RTU перебором на порту port; отмена — abort() у signal. */
    detectFormat: (environmentId: string, port: string, onEvent: (event: DetectStreamEvent) => void, signal?: AbortSignal) =>
        postStream<DetectStreamEvent>(`${R}/detect?environmentId=${environmentId}`, { port }, onEvent, signal),
}