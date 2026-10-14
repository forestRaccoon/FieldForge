'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { ErrorPayload, ParameterValue } from '@core/models'
import type { IdentifyResponse, WriteKeyResult } from '@core/runtime/types'
import { formatValue, valuesEqual } from '@core/values'
import { localize } from '@core/values/localize'
import { isAbortError, runtimeApi, type ReadTarget } from '@lib/api'
import { confirmAction } from '@lib/stores/confirm.store'
import { getDeviceLabel, getDeviceParameter, useProjectStore } from '@lib/stores/project.store'
import { describeError } from '@lib/i18n/errors'
import { useTranslation } from '@/messages'
import { useErrorToast } from './useErrorMessage'

const MAX_LISTED_ERRORS = 5
const MAX_LISTED_CHANGES = 12

/** Заголовок уведомлений об устройстве: имя и адрес. */
function labelOf(deviceId: string): string {
    return getDeviceLabel(useProjectStore.getState(), deviceId)
}

function pick<T>(source: Record<string, T>, keys: string[]): Record<string, T> {
    const out: Record<string, T> = {}
    for (const key of keys) if (key in source) out[key] = source[key]
    return out
}

/** Чтение, запись и опознание устройства с понятными уведомлениями. */
export function useDeviceActions(deviceId: string | null) {
    const { t, tp, locale } = useTranslation()
    const showError = useErrorToast()

    const [reading, setReading] = useState(false)
    const [writing, setWriting] = useState(false)
    const [identifying, setIdentifying] = useState(false)
    const readAbort = useRef<AbortController | null>(null)

    // Смена устройства или уход со страницы — начатое чтение отменяется
    useEffect(() => {
        return () => {
            readAbort.current?.abort()
            readAbort.current = null
            setReading(false)
        }
    }, [deviceId])

    // ===========================================================================
    // ЧТЕНИЕ
    // ===========================================================================

    const read = useCallback(
        async (target: ReadTarget): Promise<boolean> => {
            if (!deviceId) return false
            readAbort.current?.abort()
            const controller = new AbortController()
            readAbort.current = controller
            setReading(true)
            try {
                const result = await runtimeApi.read(deviceId, target, controller.signal)
                useProjectStore.getState().mergeValues(deviceId, result.values, result.errors)

                const failed = Object.values(result.errors)
                if (failed.length > 0) {
                    toast.warning(tp('read.partial', failed.length), {
                        description: `${labelOf(deviceId)}\n${describeError(failed[0], t)}`,
                    })
                }
                return failed.length === 0
            } catch (e) {
                if (!isAbortError(e)) showError(e, labelOf(deviceId))
                return false
            } finally {
                if (readAbort.current === controller) readAbort.current = null
                setReading(readAbort.current !== null)
            }
        },
        [deviceId, showError, t, tp]
    )

    // ===========================================================================
    // ЗАПИСЬ
    // ===========================================================================

    /** Итог записи: снятие правок, «отправлено» для access "w", проверка перечитанного значения. */
    const applyWriteResults = useCallback(
        (id: string, values: Record<string, ParameterValue>, results: Record<string, WriteKeyResult>) => {
            const store = useProjectStore.getState()
            const written: string[] = []
            const sentValues: Record<string, ParameterValue> = {}
            const failed: Array<[string, ErrorPayload]> = []

            for (const [key, result] of Object.entries(results)) {
                if (!result.ok) {
                    if (result.error) failed.push([key, result.error])
                    continue
                }
                written.push(key)
                const parameter = getDeviceParameter(store, id, key)
                if (!parameter) continue

                if (parameter.access === 'w') {
                    sentValues[key] = values[key]
                } else if (result.value !== undefined && !valuesEqual(parameter, result.value, values[key])) {
                    toast.warning(t('write.mismatch', { key, value: formatValue(parameter, result.value, locale).text }), {
                        description: labelOf(id),
                    })
                }
            }

            if (written.length > 0) store.clearEdits(id, written)
            if (Object.keys(sentValues).length > 0) store.markSent(id, sentValues)

            if (failed.length > 0) {
                const lines = failed
                    .slice(0, MAX_LISTED_ERRORS)
                    .map(([key, error]) => `${key}: ${describeError(error, t)}`)
                if (failed.length > MAX_LISTED_ERRORS) lines.push('…')
                toast.error(tp('write.failed', failed.length), { description: [labelOf(id), ...lines].join('\n') })
            }
            if (written.length > 0) toast.success(tp('write.done', written.length))

            return failed.length === 0
        },
        [locale, t, tp]
    )

    /**
     * Работающему приводу и пачке из нескольких параметров — подтверждение со списком «было → станет».
     * Одиночная правка остановленного устройства пишется сразу, чтобы не мешать наладке.
     */
    const confirmWrite = useCallback(
        async (id: string, values: Record<string, ParameterValue>): Promise<boolean> => {
            const store = useProjectStore.getState()
            const keys = Object.keys(values)
            const running = store.devices[id]?.run === 'running'
            if (!running && keys.length < 2) return true

            const saved = store.project?.devices.find((d) => d.id === id)?.values ?? {}
            const lines = keys.slice(0, MAX_LISTED_CHANGES).map((key) => {
                const p = getDeviceParameter(store, id, key)
                if (!p) return `${key}: ${String(values[key])}`
                const before = store.values[id]?.[key]?.value ?? saved[key]
                const text = (v: ParameterValue) => formatValue(p, v, locale).text
                return `${localize(p.name, locale)}: ${before !== undefined ? text(before) : '—'} → ${text(values[key])}`
            })
            if (keys.length > MAX_LISTED_CHANGES) lines.push('…')

            return confirmAction({
                title: tp('write.confirm.title', keys.length),
                description: [labelOf(id), ...(running ? [t('write.confirm.running')] : []), '', ...lines].join('\n'),
                confirmText: t('write.confirm.apply'),
                destructive: running,
            })
        },
        [locale, t, tp]
    )

    /** keys не задан — записать все правки устройства. */
    const write = useCallback(
        async (keys?: string[]): Promise<boolean> => {
            if (!deviceId) return false
            const all = useProjectStore.getState().edits[deviceId] ?? {}
            const values = keys ? pick(all, keys) : { ...all }
            if (Object.keys(values).length === 0) return true
            if (!(await confirmWrite(deviceId, values))) return false

            setWriting(true)
            try {
                let response = await runtimeApi.write(deviceId, values)

                // Состояние привода неизвестно — спрашиваем пользователя, а не просто показываем ошибку
                const blocked = Object.entries(response.results)
                    .filter(([, r]) => r.error?.code === 'write-requires-stop' && r.error.params?.state === 'unknown')
                    .map(([key]) => key)

                if (blocked.length > 0) {
                    const force = await confirmAction({
                        title: t('write.force.title'),
                        description: t('write.force.text', { list: blocked.join(', ') }),
                        confirmText: t('write.force.confirm'),
                        destructive: true,
                    })
                    if (force) {
                        const retry = await runtimeApi.write(deviceId, pick(values, blocked), true)
                        response = {
                            results: { ...response.results, ...retry.results },
                            connectionChanges: [...response.connectionChanges, ...retry.connectionChanges],
                        }
                    }
                }

                for (const change of response.connectionChanges) {
                    if (change.target === 'address' && change.applied) {
                        toast.info(t('write.addressChanged', { address: String(change.value) }), { description: labelOf(deviceId) })
                    }
                    // Роль link: сервер присылает pendingLinkPatch, баннер показывает страница проекта
                }

                return applyWriteResults(deviceId, values, response.results)
            } catch (e) {
                showError(e, labelOf(deviceId))
                return false
            } finally {
                setWriting(false)
            }
        },
        [applyWriteResults, confirmWrite, deviceId, showError, t]
    )

    // ===========================================================================
    // ОПОЗНАНИЕ
    // ===========================================================================

    /** id — другое устройство (опознание из меню схемы). */
    const identify = useCallback(async (id: string | null = deviceId): Promise<IdentifyResponse | null> => {
        if (!id) return null
        setIdentifying(true)
        try {
            const response = await runtimeApi.identify(id)
            const { identification, assigned } = response

            if (assigned) {
                const profile = useProjectStore.getState().profiles[assigned]
                toast.success(
                    t('identify.assigned', { name: profile ? `${profile.vendor} ${profile.model}` : assigned }),
                    { description: labelOf(id) }
                )
            } else if (identification.candidates.length > 1) {
                toast.info(tp('identify.candidates', identification.candidates.length))
            } else {
                const reported = identification.identity
                const info = reported
                    ? [reported.vendorName, reported.productName ?? reported.modelName, reported.revision]
                        .filter(Boolean)
                        .join(' · ')
                    : ''
                toast.warning(t('identify.none'), {
                    description: info ? `${labelOf(id)}\n${t('identify.reported', { info })}` : labelOf(id),
                })
            }
            return response
        } catch (e) {
            showError(e, labelOf(id))
            return null
        } finally {
            setIdentifying(false)
        }
    }, [deviceId, showError, t, tp])

    return { read, write, identify, reading, writing, identifying }
}