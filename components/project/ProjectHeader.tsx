'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
    ArrowLeft,
    ClipboardCheck,
    Download,
    FlaskConical,
    LayoutDashboard,
    Link as LinkIcon,
    Loader2,
    MoreHorizontal,
    PencilLine,
    Power,
    Redo2,
    Save,
    Undo2,
    Unlink,
    Workflow,
} from 'lucide-react'
import { runtimeApi } from '@lib/api'
import { ask, countEdits, countUnwritten, useProjectStore, useSimulated, useUIStore } from '@lib/stores'
import { useCloseProject, useCtrlHotkey, useErrorToast, useProjectCommands } from '@lib/hooks'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { Tip } from '@components/ui/tip'
import { ContextMenu, type MenuEntry } from '@components/canvas/ContextMenu'
import { openConfigure } from './DeviceDialogs'

export function ProjectHeader() {
    const router = useRouter()
    const { t, tp, locale } = useTranslation()
    const name = useProjectStore((s) => s.project?.meta.name ?? '')
    const dirty = useProjectStore((s) => s.dirty)
    const editsCount = useProjectStore((s) => countEdits(s.edits))
    const ready = useProjectStore((s) => s.loadState === 'ready')
    const hasLines = useProjectStore((s) => (s.project?.environments.length ?? 0) > 0)
    const anyConnected = useProjectStore((s) => Object.values(s.connections).some((c) => c.enabled))
    const history = useProjectStore((s) => s.history)
    const autosavedAt = useProjectStore((s) => s.autosavedAt)
    const autosave = useProjectStore((s) => s.project?.meta.autosave ?? true)
    const driftCheck = useProjectStore((s) => s.project?.meta.driftCheck ?? false)
    const simulated = useSimulated()
    const { save, saving, exportProject, rename, travel, setAllConnections, toggleSimulation, switching } = useProjectCommands()
    const showError = useErrorToast()
    const closeOpenProject = useCloseProject()
    const [closing, setClosing] = useState(false)
    const [menu, setMenu] = useState<{ id: 'more' | 'unwritten'; x: number; y: number; items: MenuEntry[]; title?: string } | null>(null)

    /**
     * Крестик окна при несохранённом: сохранить или нет — по выбору пользователя; false — окно остаётся.
     * «Без сохранения» закрывает проект на сервере, иначе выход из приложения спросил бы о нём ещё раз.
     */
    async function settleUnsaved(): Promise<boolean> {
        const s = useProjectStore.getState()
        if (!s.dirty && countUnwritten(s) === 0) return true
        const choice = await ask({
            title: t('project.close.unsavedTitle'),
            description: t('project.close.unsavedText'),
            confirmText: t('project.close.saveAndClose'),
            secondaryText: t('project.close.discard'),
        })
        if (choice === 'cancel') return false
        if (choice === 'confirm') return save()
        await runtimeApi.close().catch(() => undefined)
        return true
    }

    // Крестик окна Windows: страница отменяет закрытие (beforeunload), и electron/main.cjs спрашивает её этим вызовом
    const settleRef = useRef(settleUnsaved)
    settleRef.current = settleUnsaved
    useEffect(() => {
        const w = window as WindowWithClose
        let pending: Promise<boolean> | null = null
        w.fieldforgeConfirmClose = () => (pending ??= settleRef.current().finally(() => (pending = null)))
        return () => {
            delete w.fieldforgeConfirmClose
        }
    }, [])

    /** Закрытие проекта на сервере отключает его линии; несохранённое — по выбору пользователя. */
    async function closeProject() {
        const s = useProjectStore.getState()
        if (!s.projectId) return
        setClosing(true)
        if (!(await closeOpenProject({ projectId: s.projectId, name, dirty: s.dirty }))) setClosing(false)
    }

    // Ctrl+S: сохранить, если есть что сохранять (браузерное «Сохранить страницу» отключено всегда)
    useCtrlHotkey('KeyS', () => {
        const s = useProjectStore.getState()
        if (s.dirty && s.loadState === 'ready') void save()
    })

    async function updateMeta(patch: { autosave?: boolean; driftCheck?: boolean }) {
        try {
            const { project } = await runtimeApi.updateMeta(patch)
            useProjectStore.getState().applyProject(project)
        } catch (e) {
            showError(e)
        }
    }

    // Ctrl+Z — отменить, Ctrl+Shift+Z / Ctrl+Y — вернуть. В полях ввода работает обычная отмена текста
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (!(e.ctrlKey || e.metaKey) || e.altKey) return
            const redo = e.code === 'KeyY' || (e.code === 'KeyZ' && e.shiftKey)
            if (e.code !== 'KeyZ' && !redo) return
            const el = document.activeElement
            if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el as HTMLElement | null)?.isContentEditable) {
                return
            }
            e.preventDefault()
            void travel(redo ? 'redo' : 'undo')
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
    }, [travel])

    /** Меню под кнопкой: координаты — её нижний левый угол. */
    function openMenuAt(e: React.MouseEvent<HTMLElement>, id: 'more' | 'unwritten', items: MenuEntry[], title?: string) {
        const r = e.currentTarget.getBoundingClientRect()
        setMenu({ id, x: r.left - 4, y: r.bottom + 4, items, title })
    }

    function openUnwritten(e: React.MouseEvent<HTMLElement>) {
        const s = useProjectStore.getState()
        const items: MenuEntry[] = (s.project?.devices ?? []).flatMap((d) => {
            const count = Object.keys(s.edits[d.id] ?? {}).length
            return count > 0 ? [{ label: d.name, hint: String(count), icon: PencilLine, onSelect: () => openConfigure(d.id, { edited: true }) }] : []
        })
        openMenuAt(e, 'unwritten', items, t('project.unwrittenTitle'))
    }

    function openMore(e: React.MouseEvent<HTMLElement>) {
        openMenuAt(e, 'more', [
            { label: t('project.menu.export'), icon: Download, disabled: !ready, onSelect: () => void exportProject() },
            { label: t('report.menu'), icon: ClipboardCheck, disabled: !ready, onSelect: () => useUIStore.getState().setReportOpen(true) },
            'separator',
            { label: t('project.autosave.on'), checked: autosave, disabled: !ready, onSelect: () => void updateMeta({ autosave: !autosave }) },
            { label: t('project.driftCheck.on'), checked: driftCheck, disabled: !ready, onSelect: () => void updateMeta({ driftCheck: !driftCheck }) },
            'separator',
            { label: t('project.close'), icon: Power, disabled: !ready || closing, onSelect: () => void closeProject() },
        ])
    }

    const savedText = autosavedAt
        ? t('project.autosaved', { time: new Date(autosavedAt).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }) })
        : t('project.savedShort')

    return (
        <header className="flex h-11 shrink-0 items-center gap-1 border-b bg-card px-2">
            <IconButton label={t('project.back')} onClick={() => router.push('/')}>
                <ArrowLeft className="h-4 w-4" />
            </IconButton>

            <div className="flex min-w-0 items-baseline gap-2.5 pl-1">
                <ProjectNameField name={name} onRename={rename} disabled={!ready} />
                <span
                    className={cn('flex shrink-0 items-center gap-1.5 text-xs', dirty ? 'text-status-warning' : 'text-muted-foreground')}
                    title={dirty ? t('project.unsaved') : t('project.allSaved')}
                >
                    {dirty && <span className="h-1.5 w-1.5 rounded-full bg-status-warning" />}
                    {dirty ? t('project.unsavedShort') : savedText}
                </span>
            </div>

            <ViewSwitch />

            <div className="ml-auto flex items-center gap-1">
                {editsCount > 0 && (
                    <button
                        type="button"
                        onClick={openUnwritten}
                        aria-haspopup="menu"
                        aria-expanded={menu?.id === 'unwritten'}
                        title={tp('project.leave.edits', editsCount)}
                        className="mr-1 flex h-7 items-center gap-1.5 rounded-md border border-status-warning/50 bg-status-warning/10 px-2 text-xs font-medium text-status-warning transition-colors hover:bg-status-warning/20"
                    >
                        <PencilLine className="h-3.5 w-3.5" />
                        {t('project.unwrittenShort', { count: editsCount })}
                    </button>
                )}
                <IconButton label={t('project.undo')} onClick={() => void travel('undo')} disabled={!ready || history.undo === 0}>
                    <Undo2 className="h-4 w-4" />
                </IconButton>
                <IconButton label={t('project.redo')} onClick={() => void travel('redo')} disabled={!ready || history.redo === 0}>
                    <Redo2 className="h-4 w-4" />
                </IconButton>
                <span aria-hidden className="mx-1 h-5 w-px bg-border" />
                {/* Линии удалили при включённой имитации — выключатель остаётся */}
                {(hasLines || simulated) && (
                    <Button
                        variant="outline"
                        size="sm"
                        aria-pressed={simulated}
                        onClick={() => void toggleSimulation()}
                        disabled={!ready || switching}
                        title={t(simulated ? 'simulation.hintOff' : 'simulation.hintOn')}
                        className={cn(simulated && 'border-primary/50 bg-primary/15 text-primary hover:bg-primary/25 hover:text-primary')}
                    >
                        <FlaskConical className="h-3.5 w-3.5" />
                        {t('simulation.name')}
                    </Button>
                )}
                {hasLines && (
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void setAllConnections(!anyConnected)}
                        disabled={!ready || switching}
                        title={anyConnected ? t('canvas.menu.disconnectAll') : t('canvas.menu.connectAll')}
                    >
                        {switching ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : anyConnected ? (
                            <Unlink className="h-3.5 w-3.5" />
                        ) : (
                            <LinkIcon className="h-3.5 w-3.5" />
                        )}
                        {anyConnected ? t('connection.disconnectShort') : t('connection.connectShort')}
                    </Button>
                )}
                <Button
                    size="sm"
                    variant={dirty ? 'default' : 'outline'}
                    onClick={() => void save()}
                    disabled={!ready || !dirty || saving}
                    title={t('project.saveHint')}
                >
                    {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                    {saving ? t('project.saving') : t('project.save')}
                </Button>
                <IconButton label={t('project.more')} onClick={openMore} expanded={menu?.id === 'more'}>
                    {closing ? <Loader2 className="h-4 w-4 animate-spin" /> : <MoreHorizontal className="h-4 w-4" />}
                </IconButton>
            </div>

            {menu && <ContextMenu x={menu.x} y={menu.y} title={menu.title} items={menu.items} onClose={() => setMenu(null)} />}
        </header>
    )
}

function IconButton({
    label,
    onClick,
    disabled,
    expanded,
    children,
}: {
    label: string
    onClick: (e: React.MouseEvent<HTMLButtonElement>) => void
    disabled?: boolean
    /** Кнопка открывает меню: открыто ли оно. */
    expanded?: boolean
    children: React.ReactNode
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            disabled={disabled}
            aria-label={label}
            aria-haspopup={expanded === undefined ? undefined : 'menu'}
            aria-expanded={expanded}
            className="group/tip relative flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70 disabled:pointer-events-none disabled:opacity-40"
        >
            {children}
            <Tip label={label} side="bottom" />
        </button>
    )
}

// =============================================================================
// ИМЯ ПРОЕКТА (переименование по щелчку)
// =============================================================================

interface ProjectNameFieldProps {
    name: string
    onRename: (name: string) => Promise<void>
    disabled: boolean
}

function ProjectNameField({ name, onRename, disabled }: ProjectNameFieldProps) {
    const { t } = useTranslation()
    const [editing, setEditing] = useState(false)
    const [draft, setDraft] = useState(name)
    // Enter и Esc закрывают поле, после чего браузер присылает blur — второй раз не применяем
    const finished = useRef(false)

    function start() {
        if (disabled) return
        finished.current = false
        setDraft(name)
        setEditing(true)
    }

    function finish(commit: boolean) {
        if (finished.current) return
        finished.current = true
        setEditing(false)
        if (commit) void onRename(draft)
    }

    if (editing) {
        return (
            <input
                autoFocus
                value={draft}
                maxLength={200}
                onChange={(e) => setDraft(e.target.value)}
                onBlur={() => finish(true)}
                onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                        e.preventDefault()
                        finish(true)
                    } else if (e.key === 'Escape') {
                        e.preventDefault()
                        finish(false)
                    }
                }}
                className="h-7 w-72 max-w-full rounded-md border border-ring bg-background px-1.5 text-sm font-semibold outline-none ring-2 ring-ring/25"
            />
        )
    }

    return (
        <button
            type="button"
            onClick={start}
            disabled={disabled}
            title={t('project.renameHint')}
            className="block min-w-0 max-w-[40vw] truncate rounded px-1 text-left text-sm font-semibold transition-colors hover:bg-accent disabled:hover:bg-transparent"
        >
            {name}
        </button>
    )
}

type WindowWithClose = Window & { fieldforgeConfirmClose?: () => Promise<boolean> }

/** Схема или монитор: одна и та же связь и опрос, разный вид рабочей области. */
function ViewSwitch() {
    const { t } = useTranslation()
    const view = useUIStore((s) => s.projectView)
    const options = [
        { id: 'canvas', label: t('monitor.view.canvas'), icon: Workflow },
        { id: 'monitor', label: t('monitor.view.monitor'), icon: LayoutDashboard },
    ] as const
    return (
        <div role="radiogroup" aria-label={t('monitor.view.label')} className="ml-3 flex shrink-0 items-center rounded-md border bg-muted/40 p-0.5">
            {options.map((o) => (
                <button
                    key={o.id}
                    type="button"
                    role="radio"
                    aria-checked={view === o.id}
                    onClick={() => useUIStore.getState().setProjectView(o.id)}
                    className={cn(
                        'flex h-6 items-center gap-1.5 rounded px-2 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70',
                        view === o.id ? 'bg-card font-medium text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                    )}
                >
                    <o.icon className="h-3.5 w-3.5" />
                    {o.label}
                </button>
            ))}
        </div>
    )
}
