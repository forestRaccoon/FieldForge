'use client'

import { useCallback, useEffect, useRef } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { toast } from 'sonner'
import { isAbortError } from '@lib/api'
import { getDeviceLabel, getDeviceProfile, isDeviceConnected, useProjectStore, useSimulated } from '@lib/stores'
import { useTranslation } from '@/messages'
import { checkDrift } from './DriftDialog'

const TOAST_ID = 'drift-auto'
const NO_IDS: string[] = []

/**
 * Фоновая сверка конфигурации с проектом (настройка проекта «Сверка при подключении»): каждое устройство —
 * один раз за сессию, когда у него впервые есть связь. По одному устройству, с низким приоритетом: действия
 * пользователя, опрос и сканирование идут первыми. Результат — значок расхождений на схеме.
 */
export function AutoDriftCheck() {
    const { t, tp } = useTranslation()
    const simulated = useSimulated()
    // Имитаторы начинают со значений проекта — сверять с ними нечего
    const enabled = useProjectStore((s) => s.project?.meta.driftCheck ?? false) && !simulated
    const projectId = useProjectStore((s) => s.projectId)
    const online = useProjectStore(
        useShallow((s) =>
            s.project
                ? s.project.devices
                      .filter((d) => d.enabled && isDeviceConnected(s, d.id) && getDeviceProfile(s, d.id) !== null)
                      .map((d) => d.id)
                : NO_IDS
        )
    )

    const checked = useRef(new Set<string>())
    const queue = useRef<string[]>([])
    const abort = useRef<AbortController | null>(null)
    const running = useRef(false)

    const cancel = useCallback(() => {
        queue.current = []
        abort.current?.abort()
    }, [])

    const pump = useCallback(async () => {
        if (running.current) return
        running.current = true
        let done = 0
        let differ = 0
        while (queue.current.length > 0) {
            const id = queue.current.shift()!
            const controller = new AbortController()
            abort.current = controller
            const name = getDeviceLabel(useProjectStore.getState(), id)
            toast.loading(t('drift.auto.progress', { name, n: done + 1, total: done + 1 + queue.current.length }), {
                id: TOAST_ID,
                action: { label: t('drift.auto.cancel'), onClick: cancel },
            })
            try {
                const drift = await checkDrift(id, true, controller.signal)
                if (drift?.rows.some((r) => !r.parameter.autotune)) differ++
            } catch (e) {
                // Нет ответа или устройство отключили — сверка этого устройства пропускается
                if (isAbortError(e) || controller.signal.aborted) break
            }
            done++
        }
        abort.current = null
        running.current = false
        toast.dismiss(TOAST_ID)
        if (differ > 0) toast.warning(tp('drift.auto.found', differ))
    }, [cancel, t, tp])

    // Новый проект или возврат к оборудованию — новая сессия сверки
    useEffect(() => {
        checked.current = new Set()
        cancel()
    }, [projectId, simulated, cancel])

    useEffect(() => {
        if (!enabled) {
            cancel()
            return
        }
        for (const id of online) {
            if (checked.current.has(id)) continue
            checked.current.add(id)
            queue.current.push(id)
        }
        void pump()
    }, [enabled, online, pump, cancel])

    useEffect(() => cancel, [cancel])

    return null
}
