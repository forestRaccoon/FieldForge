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

    /** Избранные параметры по коду профиля (vendor.model): общие для всех его версий и устройств. */
    favorites: Record<string, string[]>
    toggleFavorite: (profileCode: string, key: string) => void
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
            favorites: {},
            toggleFavorite: (profileCode, key) =>
                set((s) => {
                    const list = s.favorites[profileCode] ?? []
                    const next = list.includes(key) ? list.filter((k) => k !== key) : [...list, key]
                    return { favorites: { ...s.favorites, [profileCode]: next } }
                }),
            setGroups: (ids, collapsed) =>
                set((s) => ({ collapsedGroups: { ...s.collapsedGroups, ...Object.fromEntries(ids.map((id) => [id, collapsed])) } })),
        }),
        {
            name: 'field-forge-ui',
            skipHydration: true,
            partialize: (s) => ({ addressFormat: s.addressFormat, collapsedGroups: s.collapsedGroups, favorites: s.favorites }),
        }
    )
)