'use client'

import { useCallback, useRef, useState } from 'react'
import { toast } from 'sonner'
import { describeLink } from '@core/models'
import type { ConnectionInfo } from '@core/runtime/types'
import { downloadFile, runtimeApi } from '@lib/api'
import { ask } from '@lib/stores/confirm.store'
import { countEdits, useProjectStore } from '@lib/stores/project.store'
import { useTranslation } from '@/messages'
import { useErrorToast } from './useErrorMessage'

/** Команды уровня проекта: сохранение, связь, переименование, экспорт, настройки шины. */
/** Линии, которые после подключения ждут порт: им отдельное сообщение, а не «подключено». */
function linkOf(environmentId: string): string {
    const env = useProjectStore.getState().project?.environments.find((e) => e.id === environmentId)
    return env ? describeLink(env.link) : ''
}

function busyNames(connections: Record<string, ConnectionInfo>): string[] {
    return [...new Set(Object.values(connections).flatMap((c) => (c.enabled && c.busy ? [c.busy.projectName] : [])))]
}

export function useProjectCommands() {
    const { t, tp } = useTranslation()
    const showError = useErrorToast()
    const [saving, setSaving] = useState(false)
    const [switching, setSwitching] = useState(false)
    const savingRef = useRef(false)

    const save = useCallback(async (): Promise<boolean> => {
        if (savingRef.current) return false
        savingRef.current = true
        setSaving(true)
        try {
            const { fileName } = await runtimeApi.save()
            useProjectStore.getState().setSaved(fileName)
            toast.success(t('project.saved'))
            return true
        } catch (e) {
            showError(e)
            return false
        } finally {
            savingRef.current = false
            setSaving(false)
        }
    }, [showError, t])

    /** Связь одной линии (порта ПК). */
    const toggleConnection = useCallback(
        async (environmentId: string) => {
            const enabled = useProjectStore.getState().connections[environmentId]?.enabled ?? false
            setSwitching(true)
            try {
                const { connections } = enabled
                    ? await runtimeApi.disconnect(environmentId)
                    : await runtimeApi.connect(environmentId)
                const connection = connections[environmentId]
                if (connection) useProjectStore.getState().applyEvent({ type: 'connection', environmentId, connection })
                if (enabled) {
                    toast.info(t('connection.disconnected'))
                } else if (connection?.busy) {
                    toast.warning(t('connection.busy.title', { link: linkOf(environmentId) }), {
                        description: t('connection.busy.text', { name: connection.busy.projectName }),
                    })
                } else if (connection?.state === 'error') {
                    toast.error(t('connection.connectFailed'), connection.error ? { description: connection.error } : undefined)
                } else {
                    toast.success(t('connection.connected'))
                }
            } catch (e) {
                showError(e)
            } finally {
                setSwitching(false)
            }
        },
        [showError, t]
    )

    /** Все линии проекта разом (шапка проекта, меню ПК). */
    const setAllConnections = useCallback(
        async (connect: boolean) => {
            setSwitching(true)
            try {
                const { connections } = connect ? await runtimeApi.connect() : await runtimeApi.disconnect()
                for (const [environmentId, connection] of Object.entries(connections)) {
                    useProjectStore.getState().applyEvent({ type: 'connection', environmentId, connection })
                }
                const failed = Object.values(connections).filter((c) => c.enabled && c.state === 'error')
                const busy = busyNames(connections)
                if (!connect) toast.info(t('connection.disconnected'))
                else if (busy.length > 0) toast.warning(t('connection.busy.text', { name: busy.join('», «') }))
                else if (failed.length > 0) toast.error(t('connection.connectFailed'), failed[0].error ? { description: failed[0].error } : undefined)
                else toast.success(t('connection.connected'))
            } catch (e) {
                showError(e)
            } finally {
                setSwitching(false)
            }
        },
        [showError, t]
    )

    /** Имитаторы вместо оборудования и обратно. Записанное только в имитаторы при выходе — по выбору пользователя. */
    const toggleSimulation = useCallback(async () => {
        const { simulation, editsBefore } = useProjectStore.getState()
        const written = simulation?.written ?? {}
        const count = countEdits(written)
        const choice =
            count > 0
                ? await ask({
                      title: t('simulation.exit.title'),
                      description: tp('simulation.exit.text', count),
                      confirmText: t('simulation.exit.keep'),
                      secondaryText: t('simulation.exit.restore'),
                  })
                : null
        if (choice === 'cancel') return
        setSwitching(true)
        try {
            useProjectStore.getState().applySnapshot(await runtimeApi.setSimulation(simulation === null))
            const s = useProjectStore.getState()
            if (choice === 'secondary') s.setEdits(editsBefore ?? {})
            // Правка, сделанная после записи в имитатор, важнее записанного
            if (choice === 'confirm') {
                const edits = { ...s.edits }
                for (const [id, values] of Object.entries(written)) edits[id] = { ...values, ...edits[id] }
                s.setEdits(edits)
            }
            if (simulation) toast.info(t('simulation.off'), { description: t('simulation.offText') })
            else toast.info(t('simulation.on'), { description: t('simulation.onText') })
        } catch (e) {
            showError(e)
        } finally {
            setSwitching(false)
        }
    }, [showError, t, tp])

    /** Забрать порт линии у другого открытого проекта: там линия отключится. */
    const takeOverPort = useCallback(
        async (environmentId: string) => {
            try {
                const { connections } = await runtimeApi.connect(environmentId, true)
                const connection = connections[environmentId]
                if (connection) useProjectStore.getState().applyEvent({ type: 'connection', environmentId, connection })
                toast.success(t('connection.takeover.done', { link: linkOf(environmentId) }))
            } catch (e) {
                showError(e)
            }
        },
        [showError, t]
    )

    const rename = useCallback(
        async (name: string) => {
            const trimmed = name.trim()
            if (!trimmed || trimmed === useProjectStore.getState().project?.meta.name) return
            try {
                const { project } = await runtimeApi.updateMeta({ name: trimmed })
                useProjectStore.getState().applyProject(project)
            } catch (e) {
                showError(e)
            }
        },
        [showError]
    )

    /** На диске лежит последняя сохранённая версия — при несохранённых изменениях спрашиваем. */
    const exportProject = useCallback(async () => {
        const s = useProjectStore.getState()
        if (!s.projectId) return
        if (s.dirty) {
            const choice = await ask({
                title: t('project.export.unsavedTitle'),
                description: t('project.export.unsavedText'),
                confirmText: t('project.export.saveAndExport'),
                secondaryText: t('project.export.asIs'),
            })
            if (choice === 'cancel') return
            if (choice === 'confirm' && !(await save())) return
        }
        try {
            await downloadFile(
                `/api/projects/${encodeURIComponent(s.projectId)}/export`,
                `${s.fileName ?? 'project'}.field-forge.json`
            )
        } catch (e) {
            showError(e)
        }
    }, [save, showError, t])

    const applyLinkPatch = useCallback(async () => {
        try {
            const { project } = await runtimeApi.applyLinkPatch()
            useProjectStore.getState().applyProject(project)
            toast.success(t('project.linkPatch.applied'))
        } catch (e) {
            showError(e)
        }
    }, [showError, t])

    const discardLinkPatch = useCallback(async () => {
        try {
            await runtimeApi.discardLinkPatch()
            useProjectStore.getState().applyEvent({ type: 'pendingLinkPatch', pending: null })
        } catch (e) {
            showError(e)
        }
    }, [showError])

    /** Отмена и возврат структуры проекта; пустая история — ничего не делаем. */
    const travel = useCallback(
        async (direction: 'undo' | 'redo') => {
            const s = useProjectStore.getState()
            if (s.loadState !== 'ready' || s.history[direction] === 0) return
            try {
                const { project } = direction === 'undo' ? await runtimeApi.undo() : await runtimeApi.redo()
                useProjectStore.getState().applyProject(project)
                toast(direction === 'undo' ? t('project.undone') : t('project.redone'), { duration: 1500 })
            } catch (e) {
                showError(e)
            }
        },
        [showError, t]
    )

    return { save, saving, toggleConnection, setAllConnections, toggleSimulation, takeOverPort, switching, rename, exportProject, applyLinkPatch, discardLinkPatch, travel }
}