'use client'

import { use, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Save, ArrowLeft, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { api, ApiClientError } from '@lib/api'
import { useProjectStore } from '@lib/stores'
import { useTranslation } from '@/messages'
import { useDeviceStatusStream } from '@lib/hooks'
import { AppShell } from '@components/layout/AppShell'
import { ProjectTree } from '@components/project/ProjectTree'
import { EnvironmentPanel } from '@components/project/EnvironmentPanel'
import { DeviceProperties } from '@components/project/DeviceProperties'
import { ParameterTable } from '@components/device/ParameterTable'
import { ScanDialog } from '@components/scanner/ScanDialog'
import { Button } from '@components/ui/button'
import type { Project, Profile } from '@core/models'

// =============================================================================
// ТИПЫ ОТВЕТА API
// =============================================================================

interface ResolvedProject {
    project: Project
    profiles: Record<string, Profile>
}

interface OpenResult {
    connectionState: string
    transportDescription: string | null
    deviceCount: number
}

// =============================================================================
// СТРАНИЦА
// =============================================================================

export default function ProjectPage({
                                        params,
                                    }: {
    params: Promise<{ fileName: string }>
}) {
    const { fileName } = use(params)
    const decoded = decodeURIComponent(fileName)

    const router = useRouter()
    const { t } = useTranslation()

    // Стор
    const project = useProjectStore((s) => s.project)
    const setProject = useProjectStore((s) => s.setProject)
    const clearProject = useProjectStore((s) => s.clearProject)
    const setConnectionState = useProjectStore((s) => s.setConnectionState)
    const hasUnsavedChanges = useProjectStore((s) => s.hasUnsavedChanges)
    const markClean = useProjectStore((s) => s.markClean)
    const selectedId = useProjectStore((s) => s.selectedDeviceId)

    // Локальное состояние
    const [loading, setLoading] = useState(true)
    const [saving, setSaving] = useState(false)
    const [scanOpen, setScanOpen] = useState(false)

    // SSE-подписка на статусы устройств.
    // Хук сам проверит fileName и не будет активен, если проект закрыт.
    useDeviceStatusStream()

    // ===========================================================================
    // ЗАГРУЗКА ПРОЕКТА
    // ===========================================================================

    useEffect(() => {
        let cancelled = false

        void (async () => {
            setLoading(true)
            try {
                // 1. Загружаем проект с резолвом профилей
                const resolved = await api.get<ResolvedProject>(
                    `/api/projects/${encodeURIComponent(decoded)}`
                )

                if (cancelled) return

                setProject(decoded, resolved.project, resolved.profiles)

                // 2. Открываем сессию (соединение с оборудованием)
                try {
                    const openResult = await api.post<OpenResult>(
                        `/api/projects/${encodeURIComponent(decoded)}/open`
                    )

                    if (cancelled) return

                    setConnectionState(
                        openResult.connectionState as never,
                        openResult.transportDescription
                    )
                } catch (e) {
                    if (cancelled) return

                    // Не критично — работаем в оффлайн-режиме
                    setConnectionState('error', null)
                    toast.warning('Не удалось подключиться к оборудованию')
                }
            } catch (e) {
                if (cancelled) return

                const message =
                    e instanceof ApiClientError
                        ? e.message
                        : 'Не удалось загрузить проект'

                toast.error(message)
                router.push('/')
            } finally {
                if (!cancelled) setLoading(false)
            }
        })()

        return () => {
            cancelled = true

            // Закрываем сессию при уходе со страницы
            void api
                .post(`/api/projects/${encodeURIComponent(decoded)}/close`)
                .catch(() => {})

            clearProject()
        }
    }, [decoded, router, setProject, setConnectionState, clearProject])

    // ===========================================================================
    // СОХРАНЕНИЕ
    // ===========================================================================

    async function handleSave() {
        if (!project) return

        setSaving(true)
        try {
            const result = await api.put<{ fileName: string }>(
                `/api/projects/${encodeURIComponent(decoded)}/save`,
                { project, previousFileName: decoded }
            )

            markClean()
            toast.success('Проект сохранён')

            // Если имя файла изменилось (проект переименовали) — перейти на новый URL
            if (result.fileName !== decoded) {
                router.replace(`/projects/${encodeURIComponent(result.fileName)}`)
            }
        } catch (e) {
            const message =
                e instanceof ApiClientError ? e.message : 'Ошибка сохранения'
            toast.error(message)
        } finally {
            setSaving(false)
        }
    }

    // ===========================================================================
    // РЕНДЕР: ЗАГРУЗКА
    // ===========================================================================

    if (loading) {
        return (
            <AppShell>
                <div className="flex items-center justify-center h-full text-muted-foreground gap-2">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {t('app.loading')}
                </div>
            </AppShell>
        )
    }

    if (!project) return null

    // ===========================================================================
    // РЕНДЕР
    // ===========================================================================

    return (
        <AppShell>
            <div className="flex flex-col h-full">
                {/* Верхняя панель */}
                <div className="h-14 border-b flex items-center justify-between px-4 shrink-0">
                    <div className="flex items-center gap-3 min-w-0">
                        <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => router.push('/')}
                            title="К списку проектов"
                        >
                            <ArrowLeft className="h-4 w-4" />
                        </Button>

                        <div className="min-w-0">
                            <div className="font-medium text-sm truncate">
                                {project.meta.name}
                            </div>
                            {hasUnsavedChanges && (
                                <div className="text-xs text-status-warning">
                                    {t('project.unsavedChanges')}
                                </div>
                            )}
                        </div>
                    </div>

                    <Button
                        onClick={() => void handleSave()}
                        disabled={saving || !hasUnsavedChanges}
                    >
                        {saving ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                            <Save className="h-4 w-4" />
                        )}
                        {saving ? 'Сохранение...' : t('project.save')}
                    </Button>
                </div>

                {/* Три колонки */}
                <div className="flex flex-1 overflow-hidden">
                    {/* Левая колонка: окружение + дерево устройств */}
                    <aside className="w-72 border-r flex flex-col shrink-0">
                        <EnvironmentPanel onScan={() => setScanOpen(true)} />

                        <div className="flex-1 overflow-auto py-2">
                            <ProjectTree />
                        </div>
                    </aside>

                    {/* Центральная колонка: параметры выбранного устройства */}
                    <div className="flex-1 overflow-hidden">
                        {selectedId ? (
                            <ParameterTable deviceId={selectedId} />
                        ) : (
                            <div className="flex items-center justify-center h-full text-muted-foreground">
                                {t('device.selectHint')}
                            </div>
                        )}
                    </div>

                    {/* Правая колонка: свойства выбранного устройства */}
                    {selectedId && (
                        <aside className="w-80 border-l overflow-auto shrink-0">
                            <DeviceProperties />
                        </aside>
                    )}
                </div>
            </div>

            {/* Модалка сканирования */}
            <ScanDialog open={scanOpen} onOpenChange={setScanOpen} />
        </AppShell>
    )
}