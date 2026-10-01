import { create } from 'zustand'
import {
    getAllParameters,
    getPrimaryEnvironment,
    type ErrorPayload,
    type ParameterValue,
    type Profile,
    type ProfileParameter,
    type Project,
    type ProjectDevice,
    type ProjectEnvironment,
    type SectionName,
} from '@core/models'
import type {
    ConnectionInfo,
    DeviceLiveState,
    LinkPatch,
    LiveValue,
    RuntimeEvent,
    RuntimeSnapshot,
    WatchTarget,
} from '@core/runtime/types'
import { getBaseValue, valuesEqual } from '@core/values'
import type { ClientErrorInfo } from '@lib/api/client'

// =============================================================================
// ТИПЫ
// =============================================================================

/**
 * idle — ничего не открыто; loading — открываем; ready — работаем;
 * error — открыть не удалось; closed — проект закрыт на сервере;
 * replaced — в другой вкладке открыт другой проект.
 */
export type LoadState = 'idle' | 'loading' | 'ready' | 'error' | 'closed' | 'replaced'
export type StreamState = 'idle' | 'connecting' | 'open' | 'lost'

export interface SentValue {
    value: ParameterValue
    at: string
}

type DeviceMap<T> = Record<string, Record<string, T>>

interface ProjectData {
    projectId: string | null
    loadState: LoadState
    loadError: ClientErrorInfo | null
    streamState: StreamState

    project: Project | null
    fileName: string | null
    dirty: boolean
    profiles: Record<string, Profile>
    missingProfiles: string[]
    connection: ConnectionInfo | null
    devices: Record<string, DeviceLiveState>
    values: DeviceMap<LiveValue>
    valueErrors: DeviceMap<ErrorPayload>
    watch: WatchTarget | null
    scanning: boolean
    pendingLinkPatch: LinkPatch | null

    selectedDeviceId: string | null
    activeSection: SectionName
    /** Правки, ещё не записанные в устройство. Живут, пока открыта вкладка. */
    edits: DeviceMap<ParameterValue>
    /** Записанные параметры access "w" — прочитать их нельзя, показываем «отправлено». */
    sent: DeviceMap<SentValue>
}

interface ProjectActions {
    beginLoad: (projectId: string) => void
    loadFailed: (error: ClientErrorInfo) => void
    applySnapshot: (snapshot: RuntimeSnapshot) => void
    applyEvent: (event: RuntimeEvent) => void
    /** Ответ команды с изменённым проектом — применяем сразу, не дожидаясь события. */
    applyProject: (project: Project, dirty?: boolean) => void
    setSaved: (fileName: string) => void
    setStreamState: (state: StreamState) => void
    reset: () => void

    selectDevice: (deviceId: string | null) => void
    setActiveSection: (section: SectionName) => void

    mergeValues: (deviceId: string, values: Record<string, LiveValue>, errors: Record<string, ErrorPayload>) => void
    /** Правка с учётом базового значения: совпала с ним — правка снимается. */
    commitEdit: (deviceId: string, parameter: ProfileParameter, value: ParameterValue) => void
    /** keys не задан — все правки устройства. */
    clearEdits: (deviceId: string, keys?: string[]) => void
    markSent: (deviceId: string, values: Record<string, ParameterValue>) => void
}

export type ProjectState = ProjectData & ProjectActions

// =============================================================================
// ХЕЛПЕРЫ
// =============================================================================

const INITIAL: ProjectData = {
    projectId: null,
    loadState: 'idle',
    loadError: null,
    streamState: 'idle',
    project: null,
    fileName: null,
    dirty: false,
    profiles: {},
    missingProfiles: [],
    connection: null,
    devices: {},
    values: {},
    valueErrors: {},
    watch: null,
    scanning: false,
    pendingLinkPatch: null,
    selectedDeviceId: null,
    activeSection: 'configuration',
    edits: {},
    sent: {},
}

/** Пустой объект для селекторов: стабильная ссылка, без лишних перерисовок. */
export const EMPTY_RECORD: Record<string, never> = Object.freeze({}) as Record<string, never>

function setInner<T>(map: DeviceMap<T>, deviceId: string, inner: Record<string, T>): DeviceMap<T> {
    const next = { ...map }
    if (Object.keys(inner).length === 0) delete next[deviceId]
    else next[deviceId] = inner
    return next
}

function prune<T>(map: Record<string, T>, ids: Set<string>): Record<string, T> {
    let changed = false
    const next: Record<string, T> = {}
    for (const [id, v] of Object.entries(map)) {
        if (ids.has(id)) next[id] = v
        else changed = true
    }
    return changed ? next : map
}

function pickSelected(current: string | null, project: Project): string | null {
    if (current && project.devices.some((d) => d.id === current)) return current
    return project.devices[0]?.id ?? null
}

/** Новая версия проекта: убираем данные удалённых устройств. */
function projectPatch(s: ProjectData, project: Project, fileName: string, dirty: boolean): Partial<ProjectData> {
    const ids = new Set(project.devices.map((d) => d.id))
    return {
        project,
        fileName,
        dirty,
        devices: prune(s.devices, ids),
        values: prune(s.values, ids),
        valueErrors: prune(s.valueErrors, ids),
        edits: prune(s.edits, ids),
        sent: prune(s.sent, ids),
        selectedDeviceId: pickSelected(s.selectedDeviceId, project),
    }
}

function snapshotPatch(s: ProjectData, snap: RuntimeSnapshot): Partial<ProjectData> {
    const ids = new Set(snap.project.devices.map((d) => d.id))
    return {
        loadState: 'ready',
        loadError: null,
        project: snap.project,
        fileName: snap.fileName,
        dirty: snap.dirty,
        profiles: snap.profiles,
        missingProfiles: snap.missingProfiles,
        connection: snap.connection,
        devices: snap.devices,
        values: snap.values,
        valueErrors: {},
        watch: snap.watch,
        scanning: snap.scanning,
        pendingLinkPatch: snap.pendingLinkPatch,
        // Незаписанные правки этого же проекта сохраняются (переход по страницам, переподключение)
        edits: prune(s.edits, ids),
        sent: prune(s.sent, ids),
        selectedDeviceId: pickSelected(s.selectedDeviceId, snap.project),
    }
}

function valuesPatch(
    s: ProjectData,
    deviceId: string,
    values: Record<string, LiveValue>,
    errors: Record<string, ErrorPayload>,
    reset: boolean
): Partial<ProjectData> {
    if (reset) {
        // Сменились профиль, адрес или порядок байт — прежние значения и правки неактуальны
        return {
            values: setInner(s.values, deviceId, {}),
            valueErrors: setInner(s.valueErrors, deviceId, {}),
            edits: setInner(s.edits, deviceId, {}),
            sent: setInner(s.sent, deviceId, {}),
        }
    }
    const nextValues = { ...(s.values[deviceId] ?? {}), ...values }
    const nextErrors = { ...(s.valueErrors[deviceId] ?? {}) }
    for (const key of Object.keys(values)) delete nextErrors[key]
    Object.assign(nextErrors, errors)
    return {
        values: { ...s.values, [deviceId]: nextValues },
        valueErrors: setInner(s.valueErrors, deviceId, nextErrors),
    }
}

// =============================================================================
// СТОР
// =============================================================================

export const useProjectStore = create<ProjectState>((set, get) => ({
    ...INITIAL,

    beginLoad: (projectId) =>
        set((s) => {
            if (s.projectId === projectId && s.project) {
                // Тот же проект: данные остаются на экране, пока приходит свежий снимок
                return s.loadState === 'ready' ? {} : { loadState: 'loading', loadError: null }
            }
            return { ...INITIAL, projectId, loadState: 'loading' }
        }),

    loadFailed: (error) => set({ loadState: 'error', loadError: error }),

    applySnapshot: (snapshot) => set((s) => snapshotPatch(s, snapshot)),

    applyEvent: (event) =>
        set((s): Partial<ProjectData> => {
            // Пока открыт чужой проект, события относятся к нему — игнорируем
            if (s.loadState === 'replaced' && event.type !== 'snapshot') return {}

            switch (event.type) {
                case 'snapshot':
                    if (s.projectId && event.snapshot.project.meta.projectId !== s.projectId) {
                        return s.project ? { loadState: 'replaced' } : {}
                    }
                    return snapshotPatch(s, event.snapshot)
                case 'project':
                    if (!s.project || event.project.meta.projectId !== s.projectId) return {}
                    return projectPatch(s, event.project, event.fileName, event.dirty)
                case 'profiles':
                    return { profiles: event.profiles, missingProfiles: event.missingProfiles }
                case 'connection':
                    return { connection: event.connection }
                case 'device':
                    return { devices: { ...s.devices, [event.deviceId]: event.state } }
                case 'values':
                    return valuesPatch(s, event.deviceId, event.values, event.errors, event.reset === true)
                case 'watch':
                    return { watch: event.watch }
                case 'scan':
                    return { scanning: event.scanning }
                case 'pendingLinkPatch':
                    return { pendingLinkPatch: event.patch }
                case 'closed':
                    return s.loadState === 'ready' ? { loadState: 'closed' } : {}
            }
        }),

    applyProject: (project, dirty = true) =>
        set((s) => (s.project ? projectPatch(s, project, s.fileName ?? '', dirty) : {})),

    setSaved: (fileName) => set({ fileName, dirty: false }),

    setStreamState: (streamState) => set({ streamState }),

    reset: () => set({ ...INITIAL }),

    selectDevice: (selectedDeviceId) => set({ selectedDeviceId }),

    setActiveSection: (activeSection) => set({ activeSection }),

    mergeValues: (deviceId, values, errors) => set((s) => valuesPatch(s, deviceId, values, errors, false)),

    commitEdit: (deviceId, parameter, value) => {
        const s = get()
        const device = findDevice(s.project, deviceId)
        const base = getBaseValue(parameter, s.values[deviceId]?.[parameter.key]?.value, device?.values[parameter.key])
        const next = { ...(s.edits[deviceId] ?? {}) }
        // Параметр только для записи — это команда: правка остаётся, даже если совпадает с прошлой
        if (parameter.access !== 'w' && base !== undefined && valuesEqual(parameter, value, base)) {
            delete next[parameter.key]
        } else {
            next[parameter.key] = value
        }
        set({ edits: setInner(s.edits, deviceId, next) })
    },

    clearEdits: (deviceId, keys) =>
        set((s) => {
            if (!keys) return { edits: setInner(s.edits, deviceId, {}) }
            const next = { ...(s.edits[deviceId] ?? {}) }
            for (const key of keys) delete next[key]
            return { edits: setInner(s.edits, deviceId, next) }
        }),

    markSent: (deviceId, values) =>
        set((s) => {
            const at = new Date().toISOString()
            const next = { ...(s.sent[deviceId] ?? {}) }
            for (const [key, value] of Object.entries(values)) next[key] = { value, at }
            return { sent: setInner(s.sent, deviceId, next) }
        }),
}))

// =============================================================================
// СЕЛЕКТОРЫ
// =============================================================================

export function findDevice(project: Project | null, deviceId: string | null): ProjectDevice | null {
    if (!project || !deviceId) return null
    return project.devices.find((d) => d.id === deviceId) ?? null
}

export function getDeviceProfile(s: ProjectData, deviceId: string | null): Profile | null {
    const ref = findDevice(s.project, deviceId)?.profileRef
    return ref ? s.profiles[ref] ?? null : null
}

export function getDeviceParameter(s: ProjectData, deviceId: string, key: string): ProfileParameter | null {
    const profile = getDeviceProfile(s, deviceId)
    return profile ? getAllParameters(profile).find((p) => p.key === key) ?? null : null
}

export function useDevice(deviceId: string | null): ProjectDevice | null {
    return useProjectStore((s) => findDevice(s.project, deviceId))
}

export function useDeviceProfile(deviceId: string | null): Profile | null {
    return useProjectStore((s) => getDeviceProfile(s, deviceId))
}

export function useEnvironment(): ProjectEnvironment | null {
    return useProjectStore((s) => (s.project ? getPrimaryEnvironment(s.project) : null))
}

/** Число незаписанных правок во всём проекте. */
export function countEdits(edits: DeviceMap<ParameterValue>): number {
    let n = 0
    for (const inner of Object.values(edits)) n += Object.keys(inner).length
    return n
}