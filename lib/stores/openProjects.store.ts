'use client'

import { useEffect } from 'react'
import { create } from 'zustand'
import type { OpenProjectSummary } from '@core/runtime/types'
import { runtimeApi } from '@lib/api'

const POLL_MS = 3000

interface OpenProjectsState {
    open: OpenProjectSummary[]
    refresh: () => Promise<void>
}

/** Проекты, открытые на сервере (во всех окнах): рельс и главная. */
export const useOpenProjects = create<OpenProjectsState>((set) => ({
    open: [],
    refresh: async () => {
        try {
            const { open } = await runtimeApi.openProjects()
            set({ open })
        } catch {
            // сервер перезапускается — следующий опрос обновит
        }
    },
}))

/** Один опрос на окно (в AppShell): раз в 3 с, пока окно видно. */
export function useOpenProjectsPolling(): void {
    useEffect(() => {
        let timer: ReturnType<typeof setTimeout> | null = null
        let stopped = false
        const tick = async () => {
            if (document.visibilityState === 'visible') await useOpenProjects.getState().refresh()
            if (!stopped) timer = setTimeout(() => void tick(), POLL_MS)
        }
        void tick()
        return () => {
            stopped = true
            if (timer) clearTimeout(timer)
        }
    }, [])
}
