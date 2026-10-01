'use client'

import { useEffect, useRef, useState } from 'react'

/**
 * Ctrl+<клавиша> (Cmd на macOS). code — физическая клавиша ('KeyS'),
 * поэтому сочетание работает в любой раскладке. Стандартное действие браузера отменяется.
 */
export function useCtrlHotkey(code: string, handler: () => void): void {
    const ref = useRef(handler)
    ref.current = handler

    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.code !== code || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return
            e.preventDefault()
            ref.current()
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
    }, [code])
}

/** Предупреждение браузера при закрытии вкладки, пока active === true. */
export function useBeforeUnload(active: boolean): void {
    useEffect(() => {
        if (!active) return
        const onBeforeUnload = (e: BeforeUnloadEvent) => {
            e.preventDefault()
            e.returnValue = ''
        }
        window.addEventListener('beforeunload', onBeforeUnload)
        return () => window.removeEventListener('beforeunload', onBeforeUnload)
    }, [active])
}

/** Текущее время, обновляется раз в intervalMs: для подписей «5 секунд назад». */
export function useNow(intervalMs: number): number {
    const [now, setNow] = useState(() => Date.now())
    useEffect(() => {
        const id = setInterval(() => setNow(Date.now()), intervalMs)
        return () => clearInterval(id)
    }, [intervalMs])
    return now
}