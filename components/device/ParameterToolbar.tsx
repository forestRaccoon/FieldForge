'use client'

import { Download, Loader2, Radio, Upload, X } from 'lucide-react'
import type { ParameterView } from '@core/runtime/types'
import { runtimeApi, type ReadTarget } from '@lib/api'
import { confirmAction, useDeviceEnvironment, useProjectStore } from '@lib/stores'
import { useErrorToast } from '@lib/hooks'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'

interface ParameterToolbarProps {
    deviceId: string
    view: ParameterView
    /** Режим поиска: действия относятся к найденным параметрам. */
    searching: boolean
    /** Читаемые параметры на экране — их опрашивает авто-обновление. */
    watchKeys: string[]
    /** Ключи на экране, которые можно прочитать. */
    readableKeys: string[]
    /** Все ключи на экране (для записи и отмены правок). */
    visibleKeys: string[]
    hasWritable: boolean
    /** Имитация: показания на экране задаёт пользователь. */
    simulated: boolean
    connected: boolean
    reading: boolean
    writing: boolean
    onRead: (target: ReadTarget) => Promise<boolean>
    onWrite: (keys: string[]) => Promise<boolean>
}

export function ParameterToolbar({
                                     deviceId,
                                     view,
                                     searching,
                                     watchKeys,
                                     readableKeys,
                                     visibleKeys,
                                     hasWritable,
                                     simulated,
                                     connected,
                                     reading,
                                     writing,
                                     onRead,
                                     onWrite,
                                 }: ParameterToolbarProps) {
    const { t, tp } = useTranslation()
    const showError = useErrorToast()
    const env = useDeviceEnvironment(deviceId)
    const watching = useProjectStore((s) => s.watch?.deviceId === deviceId)

    // Число — примитив: селектор не вызывает лишних перерисовок
    const editCount = useProjectStore((s) => {
        const edits = s.edits[deviceId]
        if (!edits) return 0
        let n = 0
        for (const key of visibleKeys) if (key in edits) n++
        return n
    })

    function editedKeys(): string[] {
        const edits = useProjectStore.getState().edits[deviceId] ?? {}
        return visibleKeys.filter((k) => k in edits)
    }

    async function toggleWatch() {
        try {
            if (watching) {
                await runtimeApi.clearWatch()
                useProjectStore.getState().applyEvent({ type: 'watch', watch: null })
            } else {
                const { watch } = await runtimeApi.setWatch({ deviceId, section: view, keys: watchKeys })
                useProjectStore.getState().applyEvent({ type: 'watch', watch })
            }
        } catch (e) {
            showError(e)
        }
    }

    async function discard() {
        const keys = editedKeys()
        if (keys.length === 0) return
        const ok = await confirmAction({
            title: t('parameter.discard'),
            description: t('parameter.discardConfirm', { count: keys.length }),
            confirmText: t('parameter.discard'),
            destructive: true,
        })
        if (ok) useProjectStore.getState().clearEdits(deviceId, keys)
    }

    const offHint = connected ? undefined : t('connection.offHint')

    return (
        <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2">
            <Button
                variant="outline"
                size="sm"
                disabled={!connected || reading || readableKeys.length === 0}
                title={offHint}
                onClick={() => void onRead(searching || view === 'favorites' ? { keys: readableKeys } : { section: view })}
            >
                {reading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                {reading ? t('parameter.reading') : searching ? t('parameter.readFound') : t('parameter.read')}
            </Button>

            <Button
                variant={watching ? 'secondary' : 'ghost'}
                size="sm"
                disabled={!connected || (!watching && readableKeys.length === 0)}
                onClick={() => void toggleWatch()}
                aria-pressed={watching}
                title={offHint ?? t('parameter.autoHint', { interval: env?.protocol.watchIntervalMs ?? 500 })}
                className={cn(watching && 'text-status-online')}
            >
                <Radio className={cn('h-3.5 w-3.5', watching && 'animate-pulse')} />
                {t('parameter.auto')}
            </Button>

            {simulated && !hasWritable && <span className="ml-auto text-xs text-primary">{t('simulation.reading')}</span>}

            {hasWritable && (
                <div className="ml-auto flex items-center gap-2">
                    {editCount > 0 && (
                        <Button variant="ghost" size="sm" onClick={() => void discard()} title={t('parameter.discard')}>
                            <X className="h-3.5 w-3.5" />
                            {t('parameter.discard')}
                        </Button>
                    )}
                    <Button
                        size="sm"
                        disabled={!connected || writing || editCount === 0}
                        title={offHint}
                        onClick={() => void onWrite(editedKeys())}
                    >
                        {writing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                        {writing
                            ? t('parameter.writing')
                            : editCount > 0
                                ? tp('parameter.writeCount', editCount)
                                : t('parameter.write')}
                    </Button>
                </div>
            )}
        </div>
    )
}