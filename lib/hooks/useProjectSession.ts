'use client'

import { useCallback, useEffect, useRef } from 'react'
import { runtimeApi, setApiProjectId, toClientError } from '@lib/api'
import { useProjectStore } from '@lib/stores/project.store'
import { useRuntimeEvents } from './useRuntimeEvents'

/**
 * Открывает проект на сервере и подписывается на события.
 * Возврат на страницу того же проекта ничего не сбрасывает: сервер вернёт текущее состояние.
 * Если сервер перезапустился (проект «закрыт»), проект открывается снова автоматически.
 */
export function useProjectSession(projectId: string) {
    const loadState = useProjectStore((s) => s.loadState)
    // Поток держим, пока на экране есть проект (в том числе в состоянии «заменён»),
    // иначе сервер решит, что вкладок нет, и отключит оборудование.
    const streamEnabled = useProjectStore((s) => s.projectId === projectId && s.project !== null)
    const opening = useRef(false)

    const open = useCallback(async () => {
        if (opening.current) return
        opening.current = true
        setApiProjectId(projectId)
        useProjectStore.getState().beginLoad(projectId)
        try {
            const snapshot = await runtimeApi.open(projectId)
            useProjectStore.getState().applySnapshot(snapshot)
        } catch (e) {
            useProjectStore.getState().loadFailed(toClientError(e))
        } finally {
            opening.current = false
        }
    }, [projectId])

    useEffect(() => {
        void open()
    }, [open])

    useEffect(() => {
        if (loadState === 'closed') void open()
    }, [loadState, open])

    useEffect(() => () => setApiProjectId(null), [])

    useRuntimeEvents(streamEnabled)

    return { loadState, reopen: open }
}