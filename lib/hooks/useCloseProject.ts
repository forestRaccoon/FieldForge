'use client'

import { useCallback } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { runtimeApi } from '@lib/api'
import { ask, countParkedUnwritten, countUnwritten, dropParked, useOpenProjects, useProjectStore } from '@lib/stores'
import { useTranslation } from '@/messages'
import { useErrorToast } from './useErrorMessage'

export interface ClosableProject {
    projectId: string
    name: string
    /** Несохранённое на сервере (для проекта в фоне). */
    dirty: boolean
}

/**
 * Закрыть открытый проект — текущий или в фоне: несохранённое — по выбору пользователя,
 * со страницы закрытого проекта — на главную. false — пользователь остался.
 */
export function useCloseProject(): (project: ClosableProject) => Promise<boolean> {
    const { t } = useTranslation()
    const router = useRouter()
    const pathname = usePathname()
    const showError = useErrorToast()

    return useCallback(
        async ({ projectId, name, dirty: serverDirty }) => {
            const s = useProjectStore.getState()
            const current = s.projectId === projectId && s.project !== null
            const dirty = current ? s.dirty : serverDirty
            const unwritten = current ? countUnwritten(s) : countParkedUnwritten(projectId)
            if (dirty || unwritten > 0) {
                const choice = await ask({
                    title: t('project.close.unsavedTitle'),
                    description: t('project.close.unsavedNamed', { name }),
                    confirmText: t('project.close.saveAndClose'),
                    secondaryText: t('project.close.discard'),
                })
                if (choice === 'cancel') return false
                if (choice === 'confirm' && dirty) {
                    try {
                        await runtimeApi.save(projectId)
                    } catch (e) {
                        showError(e)
                        return false
                    }
                }
            }
            try {
                await runtimeApi.close(projectId)
            } catch (e) {
                showError(e)
                return false
            }
            dropParked(projectId)
            if (current) {
                useProjectStore.getState().reset()
                if (pathname === `/projects/${projectId}`) router.push('/')
            }
            void useOpenProjects.getState().refresh()
            return true
        },
        [pathname, router, showError, t]
    )
}
