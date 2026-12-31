'use client'

import { useEffect } from 'react'
import { toast } from 'sonner'
import { getDesktopBridge, releasePage } from '@lib/utils'
import { useTranslation } from '@/messages'

const TOAST_ID = 'app-update'
const SHOW_MS = 30_000

/** Уведомления об обновлении программы (только приложение для Windows; главный процесс шлёт их одному окну). */
export function UpdateNotice() {
    const { t } = useTranslation()

    useEffect(() => {
        const bridge = getDesktopBridge()
        if (!bridge) return
        const manual = (version?: string) => ({ label: t('update.manual'), onClick: () => window.open(releasePage(version), '_blank') })
        return bridge.onUpdateNotice((s) => {
            if (s.status === 'updated') {
                toast.success(t('update.updated', { version: s.version }), { id: TOAST_ID })
            } else if (s.status === 'ready' && !s.failed) {
                toast(t('update.ready', { version: s.version }), {
                    id: TOAST_ID,
                    description: t('update.readyHint'),
                    duration: SHOW_MS,
                    action: { label: t('update.restartShort'), onClick: () => void bridge.restartToUpdate() },
                })
            } else if (s.status === 'ready') {
                toast.warning(t('update.failed', { version: s.version }), {
                    id: TOAST_ID,
                    description: t('update.failedHint'),
                    duration: SHOW_MS,
                    action: manual(s.version),
                })
            } else if (s.status === 'error' && s.code === 'folder') {
                toast.warning(t('update.folder', { version: s.version ?? '' }), {
                    id: TOAST_ID,
                    description: t('update.folderHint'),
                    duration: SHOW_MS,
                    action: manual(s.version),
                })
            }
        })
    }, [t])

    return null
}
