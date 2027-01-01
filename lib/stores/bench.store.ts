'use client'

import { create } from 'zustand'
import type { BenchSession, BenchSessionState, BenchSnapshot, BenchTraffic } from '@core/models'

/** Строк журнала в окне на подключение — как на сервере. */
const TRAFFIC_MAX = 500

interface BenchState {
    loaded: boolean
    stream: 'idle' | 'open' | 'lost'
    sessions: BenchSession[]
    states: Record<string, BenchSessionState>
    traffic: Record<string, BenchTraffic[]>
    selectedId: string | null
    apply: (snapshot: BenchSnapshot) => void
    select: (id: string) => void
    /** Настройки до ответа сервера (поле не прыгает назад), после — как сохранил сервер. */
    putSession: (session: BenchSession) => void
    clearTraffic: (id: string) => void
    setStream: (stream: BenchState['stream']) => void
}

/** Стенд связи: снимки с сервера (поток /api/bench/events) и выбранная вкладка. */
export const useBenchStore = create<BenchState>((set) => ({
    loaded: false,
    stream: 'idle',
    sessions: [],
    states: {},
    traffic: {},
    selectedId: null,
    apply: (snapshot) =>
        set((s) => {
            const traffic: Record<string, BenchTraffic[]> = {}
            for (const session of snapshot.sessions) {
                const lines = [...(s.traffic[session.id] ?? []), ...(snapshot.traffic[session.id] ?? [])]
                traffic[session.id] = lines.length > TRAFFIC_MAX ? lines.slice(-TRAFFIC_MAX) : lines
            }
            const selectedId = snapshot.sessions.some((x) => x.id === s.selectedId) ? s.selectedId : (snapshot.sessions[0]?.id ?? null)
            return { loaded: true, sessions: snapshot.sessions, states: snapshot.states, traffic, selectedId }
        }),
    select: (id) => set({ selectedId: id }),
    putSession: (session) =>
        set((s) => ({
            sessions: s.sessions.some((x) => x.id === session.id)
                ? s.sessions.map((x) => (x.id === session.id ? session : x))
                : [...s.sessions, session],
        })),
    clearTraffic: (id) => set((s) => ({ traffic: { ...s.traffic, [id]: [] } })),
    setStream: (stream) => set({ stream }),
}))
