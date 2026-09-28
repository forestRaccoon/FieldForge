import { create } from 'zustand'
import type { Project, ProjectDevice, Profile, ByteOrder } from '@core/models'

// =============================================================================
// ТИПЫ
// =============================================================================

export type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'error'

/** Состояние ячейки параметра в UI. */
export type CellState = 'read' | 'default' | 'edited'

interface DeviceRuntimeInfo {
    connectionState: 'unknown' | 'online' | 'offline'
    runState: 'unknown' | 'running' | 'stopped'
    lastError: string | null
}

interface ProjectState {
    // Данные проекта
    fileName: string | null
    project: Project | null
    profiles: Record<string, Profile>

    // Состояние соединения
    connectionState: ConnectionState
    transportDescription: string | null

    // UI-состояние
    selectedDeviceId: string | null
    activeSection: 'configuration' | 'monitoring' | 'communication'

    /**
     * Несохранённые правки значений: deviceId → { key → value }.
     * Живут только в памяти, не сохраняются.
     */
    editedValues: Record<string, Record<string, number>>

    /** Runtime-состояние устройств (online/offline/run). */
    deviceRuntime: Record<string, DeviceRuntimeInfo>

    /** Флаг: есть ли несохранённые изменения в самом проекте (не в параметрах). */
    hasUnsavedChanges: boolean

    // Действия
    setProject: (
        fileName: string,
        project: Project,
        profiles: Record<string, Profile>
    ) => void
    clearProject: () => void

    setConnectionState: (
        state: ConnectionState,
        description: string | null
    ) => void

    selectDevice: (deviceId: string | null) => void
    setActiveSection: (section: ProjectState['activeSection']) => void

    assignProfile: (
        deviceId: string,
        profileKey: string,
        profile: Profile
    ) => void

    // Значения
    setEditedValue: (deviceId: string, key: string, value: number) => void
    clearEditedValue: (deviceId: string, key: string) => void
    clearAllEditedValues: (deviceId?: string) => void
    getEditedCount: (deviceId: string) => number

    // Устройства
    updateDevice: (deviceId: string, patch: Partial<ProjectDevice>) => void
    updateEnvironment: (environment: Project['environment']) => void
    addDevice: (device: ProjectDevice) => void
    removeDevice: (deviceId: string) => void

    // Runtime
    setDeviceRuntime: (deviceId: string, info: Partial<DeviceRuntimeInfo>) => void

    markDirty: () => void
    markClean: () => void
}

// =============================================================================
// СТОР
// =============================================================================

export const useProjectStore = create<ProjectState>((set, get) => ({
    fileName: null,
    project: null,
    profiles: {},
    connectionState: 'disconnected',
    transportDescription: null,
    selectedDeviceId: null,
    activeSection: 'configuration',
    editedValues: {},
    deviceRuntime: {},
    hasUnsavedChanges: false,

    // ===========================================================================
    // ПРОЕКТ
    // ===========================================================================

    setProject: (fileName, project, profiles) => {
        set({
            fileName,
            project,
            profiles,
            selectedDeviceId: null,
            editedValues: {},
            deviceRuntime: {},
            hasUnsavedChanges: false,
        })
    },

    clearProject: () => {
        set({
            fileName: null,
            project: null,
            profiles: {},
            connectionState: 'disconnected',
            transportDescription: null,
            selectedDeviceId: null,
            editedValues: {},
            deviceRuntime: {},
            hasUnsavedChanges: false,
        })
    },

    setConnectionState: (state, description) => {
        set({
            connectionState: state,
            transportDescription: description,
        })
    },

    // ===========================================================================
    // UI
    // ===========================================================================

    selectDevice: (deviceId) => {
        set({ selectedDeviceId: deviceId })
    },

    setActiveSection: (section) => {
        set({ activeSection: section })
    },

    // ===========================================================================
    // ЗНАЧЕНИЯ (правки)
    // ===========================================================================

    setEditedValue: (deviceId, key, value) => {
        set((state) => ({
            editedValues: {
                ...state.editedValues,
                [deviceId]: {
                    ...(state.editedValues[deviceId] ?? {}),
                    [key]: value,
                },
            },
        }))
    },

    clearEditedValue: (deviceId, key) => {
        set((state) => {
            const deviceEdits = { ...(state.editedValues[deviceId] ?? {}) }
            delete deviceEdits[key]
            return {
                editedValues: {
                    ...state.editedValues,
                    [deviceId]: deviceEdits,
                },
            }
        })
    },

    clearAllEditedValues: (deviceId) => {
        set((state) => {
            if (deviceId) {
                const next = { ...state.editedValues }
                delete next[deviceId]
                return { editedValues: next }
            }
            return { editedValues: {} }
        })
    },

    getEditedCount: (deviceId) => {
        const edits = get().editedValues[deviceId]
        return edits ? Object.keys(edits).length : 0
    },

    // ===========================================================================
    // УСТРОЙСТВА
    // ===========================================================================

    updateDevice: (deviceId, patch) => {
        set((state) => {
            if (!state.project) return state
            return {
                project: {
                    ...state.project,
                    devices: state.project.devices.map((d) =>
                        d.id === deviceId ? ({ ...d, ...patch } as ProjectDevice) : d
                    ),
                },
                hasUnsavedChanges: true,
            }
        })
    },

    assignProfile: (deviceId, profileKey, profile) => {
        set((state) => {
            if (!state.project) return state

            // Добавляем профиль в словарь profiles
            const newProfiles = { ...state.profiles, [profileKey]: profile }

            // Добавляем ключ в project.profiles[] (если ещё нет)
            const newProfileKeys = state.project.profiles.includes(profileKey)
                ? state.project.profiles
                : [...state.project.profiles, profileKey]

            // Обновляем устройство
            const newDevices = state.project.devices.map((d) =>
                d.id === deviceId
                    ? ({
                        ...d,
                        status: 'identified',
                        profileRef: profileKey,
                        byteOrder: profile.defaults.byteOrder,
                    } as ProjectDevice)
                    : d
            )

            return {
                profiles: newProfiles,
                project: {
                    ...state.project,
                    profiles: newProfileKeys,
                    devices: newDevices,
                },
                hasUnsavedChanges: true,
            }
        })
    },
    updateEnvironment: (environment) => {
        set((state) => {
            if (!state.project) return state
            return {
                project: {
                    ...state.project,
                    environment,
                },
                hasUnsavedChanges: true,
            }
        })
    },
    addDevice: (device) => {
        set((state) => {
            if (!state.project) return state
            return {
                project: {
                    ...state.project,
                    devices: [...state.project.devices, device],
                },
                hasUnsavedChanges: true,
            }
        })
    },

    removeDevice: (deviceId) => {
        set((state) => {
            if (!state.project) return state
            return {
                project: {
                    ...state.project,
                    devices: state.project.devices.filter((d) => d.id !== deviceId),
                },
                selectedDeviceId:
                    state.selectedDeviceId === deviceId ? null : state.selectedDeviceId,
                hasUnsavedChanges: true,
            }
        })
    },

    // ===========================================================================
    // RUNTIME
    // ===========================================================================

    setDeviceRuntime: (deviceId, info) => {
        set((state) => {
            const existing = state.deviceRuntime[deviceId]
            const merged = {
                connectionState:
                    info.connectionState ?? existing?.connectionState ?? 'unknown',
                runState: info.runState ?? existing?.runState ?? 'unknown',
                lastError:
                    info.lastError !== undefined
                        ? info.lastError
                        : (existing?.lastError ?? null),
            }
            return {
                deviceRuntime: {
                    ...state.deviceRuntime,
                    [deviceId]: merged,
                },
            }
        })
    },

    markDirty: () => set({ hasUnsavedChanges: true }),
    markClean: () => set({ hasUnsavedChanges: false }),
}))