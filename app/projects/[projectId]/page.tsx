'use client'

import { use } from 'react'
import { useRouter } from 'next/navigation'
import { AlertCircle, Loader2 } from 'lucide-react'
import { countUnwritten, useProjectStore, useSimulated, useUIStore } from '@lib/stores'
import { useBeforeUnload, useProjectSession } from '@lib/hooks'
import { describeError, describeErrorDetail } from '@lib/i18n/errors'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { ProjectHeader } from '@components/project/ProjectHeader'
import { ProjectBanners } from '@components/project/ProjectBanners'
import { DeviceProperties } from '@components/project/DeviceProperties'
import { ProjectCanvas } from '@components/canvas/ProjectCanvas'
import { AutoDriftCheck } from '@components/project/AutoDriftCheck'
import { DeviceDialogsHost } from '@components/project/DeviceDialogs'
import { ReportDialog } from '@components/project/ReportDialog'
import { MonitorView } from '@components/project/MonitorView'

export default function ProjectPage({ params }: { params: Promise<{ projectId: string }> }) {
    const { projectId } = use(params)
    const { loadState, reopen } = useProjectSession(projectId)
    // Пока грузится другой проект, данные прошлого на экран не попадают
    const hasProject = useProjectStore((s) => s.projectId === projectId && s.project !== null)

    if (hasProject) return <ProjectWorkspace />
    if (loadState === 'error') return <LoadError onRetry={() => void reopen()} />
    return <Loading />
}

// =============================================================================
// РАБОЧАЯ ОБЛАСТЬ: схема, справа — свойства выбранного устройства
// =============================================================================

function ProjectWorkspace() {
    const selectedId = useProjectStore((s) => s.selectedDeviceId)
    const view = useUIStore((s) => s.projectView)
    const unsaved = useProjectStore((s) => s.dirty || countUnwritten(s) > 0)
    const simulated = useSimulated()

    // Переходы внутри приложения ничего не теряют (проект живёт на сервере), закрытие вкладки — может
    useBeforeUnload(unsaved)

    return (
        <div className="flex h-full flex-col">
            {/* Над окнами параметров и диалогов: имитацию не спутать с оборудованием */}
            {simulated && <div aria-hidden className="simulation-strip" />}
            <ProjectHeader />
            <ProjectBanners />
            <AutoDriftCheck />

            <div className="flex min-h-0 flex-1">
                <main className="min-w-0 flex-1 overflow-hidden">{view === 'monitor' ? <MonitorView /> : <ProjectCanvas />}</main>

                {selectedId && (
                    <aside className="w-80 shrink-0 overflow-y-auto border-l bg-card">
                        <DeviceProperties
                            key={selectedId}
                            deviceId={selectedId}
                            onClose={() => useProjectStore.getState().selectDevice(null)}
                        />
                    </aside>
                )}
            </div>
            <DeviceDialogsHost />
            <ReportDialog />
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