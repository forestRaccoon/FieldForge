import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type AddressFormat = 'dec' | 'hex'

interface UIState {
    /** Формат отображения адресов параметров. */
    addressFormat: AddressFormat
    setAddressFormat: (format: AddressFormat) => void
    toggleAddressFormat: () => void

    /** Свёрнутость групп параметров, заданная пользователем: ключ "<profileKey>|<section>|<groupId>". */
    collapsedGroups: Record<string, boolean>
    /** defaultCollapsed — состояние группы, пока пользователь её не трогал. */
    toggleGroup: (id: string, defaultCollapsed: boolean) => void
    /** «Свернуть все» / «Развернуть все» для групп раздела. */
    setGroups: (ids: string[], collapsed: boolean) => void

    /** Мини-карта в углу схемы. */
    minimap: boolean
    toggleMinimap: () => void

    /** Окно «Акт ПНР» открытого проекта (не сохраняется). */
    reportOpen: boolean
    setReportOpen: (open: boolean) => void

    /** Рабочая область проекта: схема или монитор (плитки устройств). */
    projectView: 'canvas' | 'monitor'
    setProjectView: (view: 'canvas' | 'monitor') => void
}

/**
 * Настройки хранятся в localStorage и подгружаются после первой отрисовки
 * (skipHydration): иначе сервер и браузер нарисуют разное, и React выдаст ошибку гидрации.
 */
export const useUIStore = create<UIState>()(
    persist(
        (set) => ({
            addressFormat: 'dec',
            setAddressFormat: (addressFormat) => set({ addressFormat }),
            toggleAddressFormat: () =>
                set((s) => ({ addressFormat: s.addressFormat === 'dec' ? 'hex' : 'dec' })),

            collapsedGroups: {},
            toggleGroup: (id, defaultCollapsed) =>
                set((s) => ({ collapsedGroups: { ...s.collapsedGroups, [id]: !(s.collapsedGroups[id] ?? defaultCollapsed) } })),
            setGroups: (ids, collapsed) =>
                set((s) => ({ collapsedGroups: { ...s.collapsedGroups, ...Object.fromEntries(ids.map((id) => [id, collapsed])) } })),

            minimap: false,
            toggleMinimap: () => set((s) => ({ minimap: !s.minimap })),

            reportOpen: false,
            setReportOpen: (reportOpen) => set({ reportOpen }),

            projectView: 'canvas',
            setProjectView: (projectView) => set({ projectView }),
        }),
        {
            name: 'field-forge-ui',
            skipHydration: true,
            partialize: (s) => ({ addressFormat: s.addressFormat, collapsedGroups: s.collapsedGroups, minimap: s.minimap }),
        }
    )
)