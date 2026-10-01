'use client'

import { use, useState } from 'react'
import { useRouter } from 'next/navigation'
import { AlertCircle, Cpu, Loader2, Plus, Radar } from 'lucide-react'
import { countEdits, useProjectStore } from '@lib/stores'
import { useBeforeUnload, useProjectSession } from '@lib/hooks'
import { describeError, describeErrorDetail } from '@lib/i18n/errors'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { ProjectHeader } from '@components/project/ProjectHeader'
import { ProjectBanners } from '@components/project/ProjectBanners'
import { ConnectionPanel } from '@components/project/ConnectionPanel'
import { DeviceTree } from '@components/project/DeviceTree'
import { DeviceProperties } from '@components/project/DeviceProperties'
import { EnvironmentDialog } from '@components/project/EnvironmentDialog'
import { AddDeviceDialog } from '@components/project/AddDeviceDialog'
import { ScanDialog } from '@components/project/ScanDialog'
import { ParameterView } from '@components/device/ParameterView'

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
// РАБОЧАЯ ОБЛАСТЬ
// =============================================================================

function ProjectWorkspace({ onReopen }: { onReopen: () => void }) {
    const selectedId = useProjectStore((s) => s.selectedDeviceId)
    const unsaved = useProjectStore((s) => s.dirty || countEdits(s.edits) > 0)
    const [envOpen, setEnvOpen] = useState(false)
    const [scanOpen, setScanOpen] = useState(false)
    const [addOpen, setAddOpen] = useState(false)

    // Переходы внутри приложения ничего не теряют (проект живёт на сервере), закрытие вкладки — может
    useBeforeUnload(unsaved)

    return (
        <div className="flex h-full flex-col">
            <ProjectHeader />
            <ProjectBanners onReopen={onReopen} />

            <div className="flex min-h-0 flex-1">
                <aside className="flex w-72 shrink-0 flex-col border-r bg-card/30">
                    <ConnectionPanel onSettings={() => setEnvOpen(true)} onScan={() => setScanOpen(true)} />
                    <DeviceTree onAdd={() => setAddOpen(true)} />
                </aside>

                <main className="min-w-0 flex-1 overflow-hidden">
                    {selectedId ? (
                        <ParameterView key={selectedId} deviceId={selectedId} />
                    ) : (
                        <EmptyWorkspace onScan={() => setScanOpen(true)} onAdd={() => setAddOpen(true)} />
                    )}
                </main>

                {selectedId && (
                    <aside className="w-80 shrink-0 overflow-y-auto border-l">
                        <DeviceProperties key={selectedId} deviceId={selectedId} />
                    </aside>
                )}
            </div>

            <EnvironmentDialog open={envOpen} onOpenChange={setEnvOpen} />
            <ScanDialog open={scanOpen} onOpenChange={setScanOpen} />
            <AddDeviceDialog open={addOpen} onOpenChange={setAddOpen} />
        </div>
    )
}

function EmptyWorkspace({ onScan, onAdd }: { onScan: () => void; onAdd: () => void }) {
    const { t } = useTranslation()
    const hasDevices = useProjectStore((s) => (s.project?.devices.length ?? 0) > 0)
    const connected = useProjectStore((s) => s.connection?.enabled ?? false)

    if (hasDevices) {
        return (
            <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                {t('device.selectHint')}
            </div>
        )
    }

    return (
        <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
            <Cpu className="h-10 w-10 text-muted-foreground/50" />
            <div className="font-medium">{t('tree.empty')}</div>
            <div className="max-w-sm text-sm text-muted-foreground">{t('tree.emptyHint')}</div>
            <div className="mt-2 flex gap-2">
                <Button onClick={onScan} disabled={!connected} title={connected ? undefined : t('tree.scanDisabled')}>
                    <Radar className="h-4 w-4" />
                    {t('tree.scan')}
                </Button>
                <Button variant="outline" onClick={onAdd}>
                    <Plus className="h-4 w-4" />
                    {t('tree.add')}
                </Button>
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