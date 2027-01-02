import { create } from 'zustand'
import {
    formatDeviceAddress,
    getAllParameters,
    getDeviceLines,
    getDeviceWireKind,
    getParameterDefault,
    getVariantSourceKeys,
    resolveProfile,
    type Protocol,
    type ErrorPayload,
    type ParameterValue,
    type Profile,
    type ProfileParameter,
    type Project,
    type ProjectDevice,
    type ProjectEnvironment,
    type SectionName,
} from '@core/models'
import type { LinkStatsSnapshot } from '@core/protocols'
import type {
    ConnectionInfo,
    DeviceLiveState,
    HistoryInfo,
    LiveValue,
    PendingLinkPatch,
    RuntimeEvent,
    RuntimeSnapshot,
    SequencedEvent,
    SimulationState,
    WatchTarget,
    ParameterView,
} from '@core/runtime/types'
import { getBaseValue, valuesEqual } from '@core/values'
import type { ClientErrorInfo } from '@lib/api/client'

// =============================================================================
// ТИПЫ
// =============================================================================

/**
 * idle — ничего не открыто; loading — открываем; ready — работаем;
 * error — открыть не удалось; closed — проект закрыт на сервере.
 */
export type LoadState = 'idle' | 'loading' | 'ready' | 'error' | 'closed'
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
    /** Связь по окружениям (портам ПК). */
    connections: Record<string, ConnectionInfo>
    devices: Record<string, DeviceLiveState>
    values: DeviceMap<LiveValue>
    valueErrors: DeviceMap<ErrorPayload>
    watch: WatchTarget | null
    pendingLinkPatch: PendingLinkPatch | null
    /** За устройства отвечают имитаторы; null — работа с оборудованием. */
    simulation: SimulationState | null
    /** Незаписанные правки на момент включения имитации: при выходе к ним можно вернуться. */
    editsBefore: DeviceMap<ParameterValue> | null
    history: HistoryInfo
    /** Счётчики обмена: линия → устройство. */
    diagnostics: Record<string, Record<string, LinkStatsSnapshot>>
    /** Время последнего автосохранения в этой сессии. */
    autosavedAt: string | null
    /** Номер последнего применённого события потока (см. RuntimeSnapshot.seq). */
    seq: number

    selectedDeviceId: string | null
    activeSection: ParameterView
    /** Правки, ещё не записанные в устройство. Живут, пока открыта вкладка. */
    edits: DeviceMap<ParameterValue>
    /** Записанные параметры access "w" — прочитать их нельзя, показываем «отправлено». */
    sent: DeviceMap<SentValue>
    /** Сверка с проектом в этой сессии: ключи расходившихся параметров (без изменённых автонастройкой). */
    drift: Record<string, string[]>
}

interface ProjectActions {
    beginLoad: (projectId: string) => void
    loadFailed: (error: ClientErrorInfo) => void
    applySnapshot: (snapshot: RuntimeSnapshot) => void
    applyEvent: (event: SequencedEvent) => void
    /** Ответ команды с изменённым проектом — применяем сразу, не дожидаясь события. */
    applyProject: (project: Project, dirty?: boolean) => void
    setSaved: (fileName: string) => void
    setStreamState: (state: StreamState) => void
    reset: () => void

    selectDevice: (deviceId: string | null) => void
    setActiveSection: (section: ParameterView) => void

    mergeValues: (deviceId: string, values: Record<string, LiveValue>, errors: Record<string, ErrorPayload>) => void
    /** Правка с учётом базового значения: совпала с ним — правка снимается. */
    commitEdit: (deviceId: string, parameter: ProfileParameter, value: ParameterValue) => void
    /** keys не задан — все правки устройства. */
    clearEdits: (deviceId: string, keys?: string[]) => void
    /** Все правки проекта разом (выход из имитации). */
    setEdits: (edits: DeviceMap<ParameterValue>) => void
    markSent: (deviceId: string, values: Record<string, ParameterValue>) => void
    /** null — сверка разобрана (пользователь оставил значения устройства). */
    setDrift: (deviceId: string, keys: string[] | null) => void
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
    connections: {},
    devices: {},
    values: {},
    valueErrors: {},
    watch: null,
    pendingLinkPatch: null,
    simulation: null,
    editsBefore: null,
    history: { undo: 0, redo: 0 },
    diagnostics: {},
    autosavedAt: null,
    seq: 0,
    selectedDeviceId: null,
    activeSection: 'configuration',
    edits: {},
    sent: {},
    drift: {},
}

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

/** Выбранное устройство сохраняется, пока оно есть в проекте; иначе — ничего не выбрано. */
function pickSelected(current: string | null, project: Project): string | null {
    return current && project.devices.some((d) => d.id === current) ? current : null
}

/** Новая версия проекта: убираем данные удалённых устройств. */
function projectPatch(s: ProjectData, project: Project, fileName: string, dirty: boolean): Partial<ProjectData> {
    const ids = new Set(project.devices.map((d) => d.id))
    return {
        project,
        fileName,
        dirty,
        connections: prune(s.connections, new Set(project.environments.map((e) => e.id))),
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
    const edits = prune(s.edits, ids)
    // Отправленные команды и сверка относились к прежним устройствам — настоящим или имитаторам
    const switched = (snap.simulation === null) !== (s.simulation === null)
    return {
        loadState: 'ready',
        loadError: null,
        project: snap.project,
        fileName: snap.fileName,
        dirty: snap.dirty,
        profiles: snap.profiles,
        missingProfiles: snap.missingProfiles,
        connections: snap.connections,
        devices: snap.devices,
        values: snap.values,
        valueErrors: {},
        watch: snap.watch,
        pendingLinkPatch: snap.pendingLinkPatch,
        simulation: snap.simulation,
        editsBefore: snap.simulation && (s.editsBefore ?? edits),
        history: snap.history,
        diagnostics: snap.diagnostics,
        seq: snap.seq,
        // Незаписанные правки этого же проекта сохраняются (переход по страницам, переподключение)
        edits,
        sent: switched ? {} : prune(s.sent, ids),
        drift: switched ? {} : s.drift,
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

function applyRuntimeEvent(s: ProjectData, event: RuntimeEvent): Partial<ProjectData> {
    switch (event.type) {
        case 'snapshot':
            // У каждого проекта свой поток; снимок другого проекта — от прежней страницы, пропускаем
            if (s.projectId && event.snapshot.project.meta.projectId !== s.projectId) return {}
            return snapshotPatch(s, event.snapshot)
        case 'project':
            if (!s.project || event.project.meta.projectId !== s.projectId) return {}
            return projectPatch(s, event.project, event.fileName, event.dirty)
        case 'profiles':
            return { profiles: event.profiles, missingProfiles: event.missingProfiles }
        case 'connection':
            return { connections: { ...s.connections, [event.environmentId]: event.connection } }
        case 'device':
            return { devices: { ...s.devices, [event.deviceId]: event.state } }
        case 'values':
            return valuesPatch(s, event.deviceId, event.values, event.errors, event.reset === true)
        case 'watch':
            return { watch: event.watch }
        case 'pendingLinkPatch':
            return { pendingLinkPatch: event.pending }
        case 'simulation':
            return { simulation: event.simulation }
        case 'history':
            return { history: event.history }
        case 'autosaved':
            return { autosavedAt: new Date().toISOString() }
        case 'diagnostics':
            return { diagnostics: { ...s.diagnostics, [event.environmentId]: event.devices } }
        case 'closed':
            return s.loadState === 'ready' ? { loadState: 'closed' } : {}
    }
}

// =============================================================================
// СТОР
// =============================================================================

type Parked = Pick<ProjectData, 'edits' | 'sent' | 'drift' | 'simulation' | 'editsBefore' | 'selectedDeviceId' | 'activeSection'>

/** Правки окна по проектам: переключение между открытыми проектами в одном окне их не теряет. */
const parked = new Map<string, Parked>()

/** Не записанное в оборудование у проекта, который сейчас в фоне этого окна. */
export function countParkedUnwritten(projectId: string): number {
    const p = parked.get(projectId)
    return p ? countUnwritten(p) : 0
}

/** Проект закрыт: его отложенные правки больше не нужны. */
export function dropParked(projectId: string): void {
    parked.delete(projectId)
}

export const useProjectStore = create<ProjectState>((set, get) => ({
    ...INITIAL,

    beginLoad: (projectId) =>
        set((s) => {
            if (s.projectId === projectId && s.project) {
                // Тот же проект: данные остаются на экране, пока приходит свежий снимок
                return s.loadState === 'ready' ? {} : { loadState: 'loading', loadError: null }
            }
            if (s.projectId && s.project) {
                const { edits, sent, drift, simulation, editsBefore, selectedDeviceId, activeSection } = s
                parked.set(s.projectId, { edits, sent, drift, simulation, editsBefore, selectedDeviceId, activeSection })
            }
            const kept = parked.get(projectId)
            parked.delete(projectId)
            return { ...INITIAL, ...kept, projectId, loadState: 'loading' }
        }),

    loadFailed: (error) => set({ loadState: 'error', loadError: error }),

    // Ответ на открытие пришёл позже событий потока — он устарел, состояние уже актуальное
    applySnapshot: (snapshot) =>
        set((s) =>
            s.projectId === snapshot.project.meta.projectId && s.loadState === 'ready' && snapshot.seq < s.seq
                ? {}
                : snapshotPatch(s, snapshot)
        ),

    applyEvent: (event) =>
        set((s): Partial<ProjectData> => {
            const patch = applyRuntimeEvent(s, event)
            // Снимок задаёт номер сам; после перезапуска сервера номера начинаются заново — берём последний
            return event.seq !== undefined && event.type !== 'snapshot' ? { ...patch, seq: event.seq } : patch
        }),

    applyProject: (project, dirty = true) =>
        set((s) => (s.project ? projectPatch(s, project, s.fileName ?? '', dirty) : {})),

    setSaved: (fileName) => set({ fileName, dirty: false, autosavedAt: null }),

    setStreamState: (streamState) => set({ streamState }),

    reset: () => set({ ...INITIAL }),

    selectDevice: (selectedDeviceId) => set({ selectedDeviceId }),

    setActiveSection: (activeSection) => set({ activeSection }),

    mergeValues: (deviceId, values, errors) => set((s) => valuesPatch(s, deviceId, values, errors, false)),

    setDrift: (deviceId, keys) =>
        set((s) => {
            const drift = { ...s.drift }
            if (keys && keys.length > 0) drift[deviceId] = keys
            else delete drift[deviceId]
            return { drift }
        }),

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

    setEdits: (edits) => set({ edits }),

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

/**
 * Профиль устройства с вариантами (масштаб по типоразмеру, шагу рампы…) по значениям источников:
 * прочитанным с устройства или сохранённым в проекте. Один объект на набор значений — без лишних перерисовок.
 */
export function getDeviceProfile(s: ProjectData, deviceId: string | null): Profile | null {
    const device = findDevice(s.project, deviceId)
    const profile = device?.profileRef ? s.profiles[device.profileRef] ?? null : null
    if (!device || !profile) return profile

    let keys = sourceKeysCache.get(profile)
    if (!keys) {
        keys = getVariantSourceKeys(getAllParameters(profile))
        sourceKeysCache.set(profile, keys)
    }
    if (keys.length === 0) return profile

    const valueOf = (key: string) => {
        const value = s.values[device.id]?.[key]?.value ?? device.values[key]
        return typeof value === 'number' ? value : undefined
    }
    const signature = keys.map((k) => valueOf(k) ?? '').join('|')
    let byValues = resolvedCache.get(profile)
    if (!byValues) {
        byValues = new Map()
        resolvedCache.set(profile, byValues)
    }
    let resolved = byValues.get(signature)
    if (!resolved) {
        resolved = resolveProfile(profile, valueOf)
        byValues.set(signature, resolved)
    }
    return resolved
}

const sourceKeysCache = new WeakMap<Profile, string[]>()
const resolvedCache = new WeakMap<Profile, Map<string, Profile>>()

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

/** Линии проекта считаются один раз на версию проекта. */
const linesCache = new WeakMap<Project, Map<string, string>>()

export function getLines(project: Project): Map<string, string> {
    let lines = linesCache.get(project)
    if (!lines) {
        lines = getDeviceLines(project)
        linesCache.set(project, lines)
    }
    return lines
}

/** Окружение, к порту которого устройство подключено проводами; null — устройство вне линии. */
export function getDeviceEnvironment(s: ProjectData, deviceId: string | null): ProjectEnvironment | null {
    if (!s.project || !deviceId) return null
    const envId = getLines(s.project).get(deviceId)
    return envId ? s.project.environments.find((e) => e.id === envId) ?? null : null
}

export function useEnvironment(environmentId: string | null): ProjectEnvironment | null {
    return useProjectStore((s) => s.project?.environments.find((e) => e.id === environmentId) ?? null)
}

export function useDeviceEnvironment(deviceId: string | null): ProjectEnvironment | null {
    return useProjectStore((s) => getDeviceEnvironment(s, deviceId))
}

/** Линия включена и порт за ней: не ждёт, пока его освободит другой открытый проект. */
export function isLineUp(c: ConnectionInfo | undefined): boolean {
    return !!c?.enabled && !c.busy
}

/** Устройство на линии, и связь этой линии включена. */
export function isDeviceConnected(s: ProjectData, deviceId: string | null): boolean {
    const env = getDeviceEnvironment(s, deviceId)
    return env ? isLineUp(s.connections[env.id]) : false
}

/** Протокол, по которому устройство работает: линии, провода, иначе первый из его протоколов. */
export function getDeviceProtocol(s: ProjectData, deviceId: string | null): Protocol | null {
    const device = findDevice(s.project, deviceId)
    if (!device || !s.project) return null
    return getDeviceEnvironment(s, deviceId)?.kind ?? getDeviceWireKind(s.project, device.id) ?? device.protocols[0]
}

export function useDeviceProtocol(deviceId: string | null): Protocol | null {
    return useProjectStore((s) => getDeviceProtocol(s, deviceId))
}

/** «ПЧ насоса 1 (5)» — для уведомлений: имя и адрес на линии. */
export function getDeviceLabel(s: ProjectData, deviceId: string): string {
    const device = findDevice(s.project, deviceId)
    if (!device) return ''
    const env = getDeviceEnvironment(s, deviceId)
    return env && device.address ? `${device.name} (${formatDeviceAddress(device.address, env)})` : device.name
}

export function useDeviceConnected(deviceId: string | null): boolean {
    return useProjectStore((s) => isDeviceConnected(s, deviceId))
}

/**
 * Сколько параметров по последней сверке ещё расходится с проектом. Сходится, когда значение устройства
 * снова равно проектному: вернули проектное и записали или сохранили проект с прочитанными значениями.
 */
export function getDriftCount(s: ProjectData, deviceId: string): number {
    const keys = s.drift[deviceId]
    const device = keys ? findDevice(s.project, deviceId) : null
    if (!keys || !device) return 0
    let n = 0
    for (const key of keys) {
        const p = getDeviceParameter(s, deviceId, key)
        const live = s.values[deviceId]?.[key]?.value
        if (!p || live === undefined) continue
        const project = device.values[key] ?? getParameterDefault(p)
        if (project !== undefined && !valuesEqual(p, project, live)) n++
    }
    return n
}

export function useDriftCount(deviceId: string): number {
    return useProjectStore((s) => getDriftCount(s, deviceId))
}

/** Число незаписанных правок во всём проекте. */
export function countEdits(edits: DeviceMap<ParameterValue>): number {
    let n = 0
    for (const inner of Object.values(edits)) n += Object.keys(inner).length
    return n
}

/** Сколько не записано в оборудование: правки и то, что записано только в имитаторы. С закрытием проекта это пропадёт. */
export function countUnwritten(s: Pick<ProjectData, 'edits' | 'simulation'>): number {
    return countEdits(s.edits) + countEdits(s.simulation?.written ?? {})
}

export function useSimulated(): boolean {
    return useProjectStore((s) => s.simulation !== null)
}