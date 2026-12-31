import { useEffect, useState } from 'react'
import { getDesktopBridge, type AppUpdateState } from '@lib/utils'

/** Состояние обновления программы; null — браузер или сборка без обновления. */
export function useAppUpdate(): AppUpdateState | null {
    const [state, setState] = useState<AppUpdateState | null>(null)
    useEffect(() => {
        const bridge = getDesktopBridge()
        if (!bridge) return
        let pushed = false
        const off = bridge.onUpdate((s) => {
            pushed = true
            setState(s)
        })
        // Ответ на запрос мог устареть, пока шёл: свежее состояние уже пришло рассылкой
        void bridge.getUpdate().then((s) => !pushed && s && setState(s))
        return () => {
            pushed = true
            off()
        }
    }, [])
    return state?.status === 'unsupported' ? null : state
}
