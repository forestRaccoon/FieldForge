'use client'

import { createContext, useContext } from 'react'
import type { ProtocolFamily } from '@core/models'

export interface ParameterContextValue {
    deviceId: string
    /** Добавить параметр в избранное устройства или убрать из него (хранится в проекте). */
    toggleFavorite: (key: string) => void
    family: ProtocolFamily
    /** Связь с оборудованием включена. */
    connected: boolean
    writing: boolean
    write: (keys?: string[]) => Promise<boolean>
}

const ParameterContext = createContext<ParameterContextValue | null>(null)

export const ParameterContextProvider = ParameterContext.Provider

export function useParameterContext(): ParameterContextValue {
    const value = useContext(ParameterContext)
    if (!value) throw new Error('useParameterContext вне ParameterView')
    return value
}