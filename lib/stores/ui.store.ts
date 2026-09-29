import { create } from 'zustand'
import { persist } from 'zustand/middleware'

// =============================================================================
// ТИПЫ
// =============================================================================

export type AddressFormat = 'dec' | 'hex'

interface UIState {
    /** Формат отображения адресов Modbus-регистров. */
    addressFormat: AddressFormat
    setAddressFormat: (format: AddressFormat) => void
    toggleAddressFormat: () => void
}

// =============================================================================
// СТОР
// =============================================================================

export const useUIStore = create<UIState>()(
    persist(
        (set) => ({
            addressFormat: 'dec',
            setAddressFormat: (format) => set({ addressFormat: format }),
            toggleAddressFormat: () =>
                set((state) => ({
                    addressFormat: state.addressFormat === 'dec' ? 'hex' : 'dec',
                })),
        }),
        {
            name: 'field-forge-ui',
        }
    )
)