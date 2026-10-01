import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type AddressFormat = 'dec' | 'hex'

interface UIState {
    /** Формат отображения адресов параметров. */
    addressFormat: AddressFormat
    setAddressFormat: (format: AddressFormat) => void
    toggleAddressFormat: () => void

    /** Свёрнутые группы параметров: ключ "<profileKey>|<section>|<groupId>". */
    collapsedGroups: Record<string, true>
    toggleGroup: (id: string) => void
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
            toggleGroup: (id) =>
                set((s) => {
                    const next = { ...s.collapsedGroups }
                    if (next[id]) delete next[id]
                    else next[id] = true
                    return { collapsedGroups: next }
                }),
        }),
        {
            name: 'field-forge-ui',
            skipHydration: true,
            partialize: (s) => ({ addressFormat: s.addressFormat, collapsedGroups: s.collapsedGroups }),
        }
    )
)