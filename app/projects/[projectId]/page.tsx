'use client'

import { use } from 'react'
import { useRouter } from 'next/navigation'
import { AlertCircle, Loader2, X } from 'lucide-react'
import { countEdits, useProjectStore } from '@lib/stores'
import { useBeforeUnload, useProjectSession } from '@lib/hooks'
import { describeError, describeErrorDetail } from '@lib/i18n/errors'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { ProjectHeader } from '@components/project/ProjectHeader'
import { ProjectBanners } from '@components/project/ProjectBanners'
import { DeviceProperties } from '@components/project/DeviceProperties'
import { ProjectCanvas } from '@components/canvas/ProjectCanvas'
import { AutoDriftCheck } from '@components/project/AutoDriftCheck'

export default function ProjectPage({ params }: { params: Promise<{ projectId: string }> }) {
    const { projectId } = use(params)
    const { loadState, reopen } = useProjectSession(projectId)
    // Пока грузится другой проект, данные прошлого на экран не попадают
    const hasProject = useProjectStore((s) => s.projectId === projectId && s.project !== null)

    if (hasProject) return <ProjectWorkspace onReopen={() => void reopen()} />
    if (loadState === 'error') return <LoadError onRetry={() => void reopen()} />
    return <Loading />
}

// =============================================================================
// РАБОЧАЯ ОБЛАСТЬ: схема, справа — свойства выбранного устройства
// =============================================================================

function ProjectWorkspace({ onReopen }: { onReopen: () => void }) {
    const { t } = useTranslation()
    const selectedId = useProjectStore((s) => s.selectedDeviceId)
    const unsaved = useProjectStore((s) => s.dirty || countEdits(s.edits) > 0)

    // Переходы внутри приложения ничего не теряют (проект живёт на сервере), закрытие вкладки — может
    useBeforeUnload(unsaved)

    return (
        <div className="flex h-full flex-col">
            <ProjectHeader />
            <ProjectBanners onReopen={onReopen} />
            <AutoDriftCheck />

            <div className="flex min-h-0 flex-1">
                <main className="min-w-0 flex-1 overflow-hidden">
                    <ProjectCanvas />
                </main>

                {selectedId && (
                    <aside className="relative w-80 shrink-0 overflow-y-auto border-l bg-background">
                        <Button
                            variant="ghost"
                            size="icon"
                            className="absolute right-2 top-2 h-7 w-7"
                            onClick={() => useProjectStore.getState().selectDevice(null)}
                            title={t('common.close')}
                        >
                            <X className="h-4 w-4" />
                        </Button>
                        <DeviceProperties key={selectedId} deviceId={selectedId} />
                    </aside>
                )}
            </div>
        </div>
    )
}

// =============================================================================
// ЗАГРУЗКА И ОШИБКА
// =============================================================================

function Loading() {
    const { t } = useTranslation()
    return (
        <div className="flex h-full items-center justify-center gap-2 text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            {t('project.loading')}
        </div>
    )
}

function LoadError({ onRetry }: { onRetry: () => void }) {
    const { t } = useTranslation()
    const router = useRouter()
    const error = useProjectStore((s) => s.loadError)
    const detail = error ? describeErrorDetail(error) : null

    return (
        <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
            <AlertCircle className="h-10 w-10 text-destructive" />
            <div className="font-medium">{t('project.loadFailed')}</div>
            {error && <div className="max-w-md text-sm text-muted-foreground">{describeError(error, t)}</div>}
            {detail && <div className="max-w-md font-mono text-xs text-muted-foreground">{detail}</div>}
            <div className="mt-2 flex gap-2">
                <Button variant="outline" onClick={() => router.push('/')}>
                    {t('project.back')}
                </Button>
                <Button onClick={onRetry}>{t('common.retry')}</Button>
            </div>
        </div>
    )
}