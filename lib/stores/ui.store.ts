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
        }),
        {
            name: 'field-forge-ui',
            skipHydration: true,
            partialize: (s) => ({ addressFormat: s.addressFormat, collapsedGroups: s.collapsedGroups }),
        }
    )
)