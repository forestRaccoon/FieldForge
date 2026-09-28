'use client'

import { use, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Save, ArrowLeft, Loader2, Download } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@lib/api'
import { useProjectStore } from '@lib/stores'
import { useTranslation } from '@/messages'
import { useDeviceStatusStream, useErrorMessage } from '@lib/hooks'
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
    const translateError = useErrorMessage()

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
    useDeviceStatusStream()

    // ===========================================================================
    // ЗАГРУЗКА ПРОЕКТА
    // ===========================================================================

    useEffect(() => {
        let cancelled = false

        void (async () => {
            setLoading(true)
            try {
                const resolved = await api.get<ResolvedProject>(
                    `/api/projects/${encodeURIComponent(decoded)}`
                )

                if (cancelled) return

                setProject(decoded, resolved.project, resolved.profiles)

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

                    setConnectionState('error', null)
                    toast.warning(t('connection.failed'))
                }
            } catch (e) {
                if (cancelled) return

                toast.error(translateError(e))
                router.push('/')
            } finally {
                if (!cancelled) setLoading(false)
            }
        })()

        return () => {
            cancelled = true

            void api
                .post(`/api/projects/${encodeURIComponent(decoded)}/close`)
                .catch(() => {})

            clearProject()
        }
    }, [
        decoded,
        router,
        setProject,
        setConnectionState,
        clearProject,
        t,
        translateError,
    ])

    // ===========================================================================
    // СОХРАНЕНИЕ
    // ===========================================================================

    async function handleSave() {
        if (!project) return

        setSaving(true)
        try {
            // 1. Сохраняем проект на диск
            const result = await api.put<{ fileName: string }>(
                `/api/projects/${encodeURIComponent(decoded)}/save`,
                { project, previousFileName: decoded }
            )

            markClean()

            // 2. Если проект переименован — уходим на новый URL.
            //    Там страница перемонтируется, sessionManager пересоздастся сам.
            if (result.fileName !== decoded) {
                toast.success(t('project.saved'))
                router.replace(`/projects/${encodeURIComponent(result.fileName)}`)
                return
            }

            // 3. Переоткрываем сессию, чтобы sessionManager получил
            //    актуальные настройки окружения (COM-порт, TCP-сеть и т. п.)
            try {
                await api.post(`/api/projects/${encodeURIComponent(decoded)}/close`)

                const openResult = await api.post<{
                    connectionState: string
                    transportDescription: string | null
                    deviceCount: number
                }>(`/api/projects/${encodeURIComponent(decoded)}/open`)

                setConnectionState(
                    openResult.connectionState as never,
                    openResult.transportDescription
                )

                toast.success(t('project.saved'))
            } catch (e) {
                // Сохранение прошло, но переоткрытие упало —
                // сообщаем пользователю, что соединение нужно восстановить вручную
                setConnectionState('error', null)
                toast.warning(t('project.savedButReconnectFailed'))
            }
        } catch (e) {
            toast.error(translateError(e))
        } finally {
            setSaving(false)
        }
    }

    // ===========================================================================
    // ЭКСПОРТ
    // ===========================================================================

    function handleExport() {
        // Просто скачиваем файл через навигацию браузера.
        // Сервер отдаёт Content-Disposition: attachment — браузер сам сохранит.
        window.location.href = `/api/projects/${encodeURIComponent(decoded)}/export`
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
                            title={t('project.list')}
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

                    <div className="flex items-center gap-2">
                        <Button
                            variant="outline"
                            onClick={handleExport}
                            title={t('project.exportHint')}
                        >
                            <Download className="h-4 w-4" />
                            {t('project.export')}
                        </Button>

                        <Button
                            onClick={() => void handleSave()}
                            disabled={saving || !hasUnsavedChanges}
                        >
                            {saving ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                                <Save className="h-4 w-4" />
                            )}
                            {saving ? t('project.saving') : t('project.save')}
                        </Button>
                    </div>
                </div>

                {/* Три колонки */}
                <div className="flex flex-1 overflow-hidden">
                    <aside className="w-72 border-r flex flex-col shrink-0">
                        <EnvironmentPanel onScan={() => setScanOpen(true)} />
                        <div className="flex-1 overflow-auto py-2">
                            <ProjectTree />
                        </div>
                    </aside>

                    <div className="flex-1 overflow-hidden">
                        {selectedId ? (
                            <ParameterTable deviceId={selectedId} />
                        ) : (
                            <div className="flex items-center justify-center h-full text-muted-foreground">
                                {t('device.selectHint')}
                            </div>
                        )}
                    </div>

                    {selectedId && (
                        <aside className="w-80 border-l overflow-auto shrink-0">
                            <DeviceProperties />
                        </aside>
                    )}
                </div>
            </div>

            <ScanDialog open={scanOpen} onOpenChange={setScanOpen} />
        </AppShell>
    )
}