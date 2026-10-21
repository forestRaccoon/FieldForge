'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Check, CircleDot, Download, GitCompareArrows, Loader2, PencilLine, Power, Redo2, Save, Timer, TimerOff, Undo2 } from 'lucide-react'
import { PROTOCOL_COLORS, PROTOCOL_INFO } from '@core/models'
import { runtimeApi } from '@lib/api'
import { ask, countEdits, useProjectStore } from '@lib/stores'
import { useCtrlHotkey, useErrorToast, useProjectCommands } from '@lib/hooks'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'

export function ProjectHeader() {
    const router = useRouter()
    const { t, tp, locale } = useTranslation()
    const name = useProjectStore((s) => s.project?.meta.name ?? '')
    const dirty = useProjectStore((s) => s.dirty)
    const editsCount = useProjectStore((s) => countEdits(s.edits))
    const ready = useProjectStore((s) => s.loadState === 'ready')
    const envs = useProjectStore((s) => s.project?.environments)
    const history = useProjectStore((s) => s.history)
    const autosavedAt = useProjectStore((s) => s.autosavedAt)
    const autosave = useProjectStore((s) => s.project?.meta.autosave ?? true)
    const driftCheck = useProjectStore((s) => s.project?.meta.driftCheck ?? false)
    const { save, saving, exportProject, rename, travel } = useProjectCommands()
    const showError = useErrorToast()
    const [closing, setClosing] = useState(false)

    /** Несохранённое перед закрытием: сохранить или нет — по выбору пользователя; false — остаться в проекте. */
    async function settleUnsaved(): Promise<boolean> {
        const s = useProjectStore.getState()
        if (!s.dirty && countEdits(s.edits) === 0) return true
        const choice = await ask({
            title: t('project.close.unsavedTitle'),
            description: t('project.close.unsavedText'),
            confirmText: t('project.close.saveAndClose'),
            secondaryText: t('project.close.discard'),
        })
        if (choice === 'cancel') return false
        return choice === 'secondary' || (await save())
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

    /** Закрытие проекта на сервере отключает все линии; несохранённое — по выбору пользователя. */
    async function closeProject() {
        if (!(await settleUnsaved())) return
        setClosing(true)
        try {
            await runtimeApi.close()
            router.push('/')
        } catch (e) {
            showError(e)
            setClosing(false)
        }
    }

    // Ctrl+S: сохранить, если есть что сохранять (браузерное «Сохранить страницу» отключено всегда)
    useCtrlHotkey('KeyS', () => {
        const s = useProjectStore.getState()
        if (s.dirty && s.loadState === 'ready') void save()
    })

    async function toggleDriftCheck() {
        try {
            const { project } = await runtimeApi.updateMeta({ driftCheck: !driftCheck })
            useProjectStore.getState().applyProject(project)
        } catch (e) {
            showError(e)
        }
    }

    async function toggleAutosave() {
        try {
            const { project } = await runtimeApi.updateMeta({ autosave: !autosave })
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

    return (
        <header className="flex h-14 shrink-0 items-center gap-3 border-b px-4">
            <Button variant="ghost" size="icon" onClick={() => router.push('/')} title={t('project.back')}>
                <ArrowLeft className="h-4 w-4" />
            </Button>

            <div className="min-w-0 flex-1">
                <ProjectNameField name={name} onRename={rename} disabled={!ready} />
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
                    {envs?.map((env) => (
                        <span
                            key={env.id}
                            className="flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 font-medium text-muted-foreground"
                        >
                            <span className="h-2 w-2 rounded-full" style={{ background: PROTOCOL_COLORS[env.kind] }} />
                            {PROTOCOL_INFO[env.kind].label}
                        </span>
                    ))}
                    {dirty ? (
                        <span className="flex items-center gap-1 text-status-warning">
                            <CircleDot className="h-3 w-3" />
                            {t('project.unsaved')}
                        </span>
                    ) : (
                        <span className="flex items-center gap-1 text-muted-foreground">
                            <Check className="h-3 w-3" />
                            {autosavedAt
                                ? t('project.autosaved', {
                                    time: new Date(autosavedAt).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }),
                                })
                                : t('project.allSaved')}
                        </span>
                    )}
                    <button
                        type="button"
                        onClick={() => void toggleAutosave()}
                        disabled={!ready}
                        title={t(autosave ? 'project.autosave.onHint' : 'project.autosave.offHint')}
                        className={cn(
                            'flex items-center gap-1 rounded px-1 transition-colors hover:bg-muted hover:text-foreground',
                            autosave ? 'text-muted-foreground' : 'text-muted-foreground/60'
                        )}
                    >
                        {autosave ? <Timer className="h-3 w-3" /> : <TimerOff className="h-3 w-3" />}
                        {t(autosave ? 'project.autosave.on' : 'project.autosave.off')}
                    </button>
                    <button
                        type="button"
                        onClick={() => void toggleDriftCheck()}
                        disabled={!ready}
                        aria-pressed={driftCheck}
                        title={t(driftCheck ? 'project.driftCheck.onHint' : 'project.driftCheck.offHint')}
                        className={cn(
                            'flex items-center gap-1 rounded px-1 transition-colors hover:bg-muted hover:text-foreground',
                            driftCheck ? 'text-muted-foreground' : 'text-muted-foreground/60'
                        )}
                    >
                        <GitCompareArrows className="h-3 w-3" />
                        {t(driftCheck ? 'project.driftCheck.on' : 'project.driftCheck.off')}
                    </button>
                    {editsCount > 0 && (
                        <span className="flex items-center gap-1 text-status-warning">
                            <PencilLine className="h-3 w-3" />
                            {tp('project.leave.edits', editsCount)}
                        </span>
                    )}
                </div>
            </div>

            <div className="flex">
                <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => void travel('undo')}
                    disabled={!ready || history.undo === 0}
                    title={t('project.undo')}
                >
                    <Undo2 className="h-4 w-4" />
                </Button>
                <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => void travel('redo')}
                    disabled={!ready || history.redo === 0}
                    title={t('project.redo')}
                >
                    <Redo2 className="h-4 w-4" />
                </Button>
            </div>
            <Button variant="outline" onClick={() => void exportProject()} title={t('project.exportHint')} disabled={!ready}>
                <Download className="h-4 w-4" />
                {t('project.export')}
            </Button>
            <Button onClick={() => void save()} disabled={!ready || !dirty || saving} title={t('project.saveHint')}>
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                {saving ? t('project.saving') : t('project.save')}
            </Button>
            <Button variant="outline" onClick={() => void closeProject()} disabled={!ready || closing} title={t('project.close.hint')}>
                {closing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Power className="h-4 w-4" />}
                {t('project.close')}
            </Button>
        </header>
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
                className="h-6 w-full max-w-md rounded border border-ring bg-background px-1.5 text-sm font-medium outline-none"
            />
        )
    }

    return (
        <button
            type="button"
            onClick={start}
            disabled={disabled}
            title={t('project.renameHint')}
            className="block max-w-full truncate text-left text-sm font-medium decoration-dotted underline-offset-4 hover:underline disabled:no-underline"
        >
            {name}
        </button>
    )
}

type WindowWithClose = Window & { fieldforgeConfirmClose?: () => Promise<boolean> }
