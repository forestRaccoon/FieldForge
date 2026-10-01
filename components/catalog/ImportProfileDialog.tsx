'use client'

import { useRef, useState } from 'react'
import { AlertCircle, AlertTriangle, CheckCircle2, FileJson, Loader2, Upload } from 'lucide-react'
import { toast } from 'sonner'
import type { SchemaIssue } from '@core/models'
import { catalogApi, toClientError } from '@lib/api'
import { useErrorToast } from '@lib/hooks'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'

type State =
    | { kind: 'input' }
    | { kind: 'busy' }
    | { kind: 'exists'; key: string }
    | { kind: 'error'; title: string; message: string; issues: SchemaIssue[] }
    | { kind: 'done'; key: string; overwritten: boolean; warnings: SchemaIssue[] }

const MAX_SHOWN = 30

function toIssues(details: unknown): SchemaIssue[] {
    if (!Array.isArray(details)) return []
    return details
        .filter((d): d is Record<string, unknown> => typeof d === 'object' && d !== null)
        .map((d) => ({
            path: typeof d.path === 'string' ? d.path : typeof d.existingKey === 'string' ? d.existingKey : '',
            message: typeof d.message === 'string' ? d.message : '',
        }))
        .filter((d) => d.message)
}

interface ImportProfileDialogProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    onImported: () => void
}

export function ImportProfileDialog({ open, onOpenChange, onImported }: ImportProfileDialogProps) {
    const { t, tp } = useTranslation()
    const showError = useErrorToast()
    const fileRef = useRef<HTMLInputElement>(null)
    const pending = useRef('')
    const [state, setState] = useState<State>({ kind: 'input' })
    const [text, setText] = useState('')
    const [dragging, setDragging] = useState(false)

    function reset() {
        setState({ kind: 'input' })
        setText('')
        pending.current = ''
    }

    function handleOpenChange(next: boolean) {
        if (state.kind === 'busy') return
        if (!next) reset()
        onOpenChange(next)
    }

    async function submit(document: string, overwrite: boolean) {
        pending.current = document
        setState({ kind: 'busy' })
        try {
            const result = await catalogApi.importProfile(document, overwrite)
            const key = `${result.profile.code}@${result.profile.version}`
            toast.success(result.overwritten ? t('profileImport.overwritten', { key }) : t('profileImport.done', { key }))
            onImported()
            setState({ kind: 'done', key, overwritten: result.overwritten, warnings: result.warnings })
        } catch (e) {
            const info = toClientError(e)
            const issues = toIssues(info.details)
            switch (info.code) {
                case 'profile-exists':
                    setState({ kind: 'exists', key: String(info.params.key ?? '') })
                    return
                case 'profile-conflict':
                    setState({ kind: 'error', title: t('profileImport.conflict'), message: info.message, issues })
                    return
                case 'unsupported-format':
                    setState({
                        kind: 'error',
                        title: t('profileImport.unsupported'),
                        message: `${info.message}. ${t('profileImport.unsupportedHint')}`,
                        issues: [],
                    })
                    return
                case 'schema':
                    setState({
                        kind: 'error',
                        title: t('profileImport.invalid'),
                        message: tp('profileImport.issues', issues.length),
                        issues,
                    })
                    return
                case 'bad-request':
                    setState({ kind: 'error', title: t('profileImport.invalid'), message: info.message, issues: [] })
                    return
                default:
                    showError(e)
                    setState({ kind: 'input' })
            }
        }
    }

    async function readFile(file: File | undefined) {
        if (!file) return
        try {
            await submit(await file.text(), false)
        } catch {
            toast.error(t('profileImport.readError'))
        }
    }

    return (
        <Dialog open={open} onOpenChange={handleOpenChange}>
            <DialogContent className="flex max-h-[90vh] flex-col overflow-hidden sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle>{t('profileImport.title')}</DialogTitle>
                    {state.kind === 'input' && <DialogDescription>{t('profileImport.text')}</DialogDescription>}
                </DialogHeader>

                <div className="-mx-6 min-h-0 flex-1 overflow-y-auto px-6">
                    {state.kind === 'input' && (
                        <div className="space-y-4">
                            <input
                                ref={fileRef}
                                type="file"
                                accept=".json,application/json"
                                className="hidden"
                                onChange={(e) => {
                                    const file = e.target.files?.[0]
                                    if (fileRef.current) fileRef.current.value = ''
                                    void readFile(file)
                                }}
                            />
                            <button
                                type="button"
                                onClick={() => fileRef.current?.click()}
                                onDragOver={(e) => {
                                    e.preventDefault()
                                    setDragging(true)
                                }}
                                onDragLeave={() => setDragging(false)}
                                onDrop={(e) => {
                                    e.preventDefault()
                                    setDragging(false)
                                    void readFile(e.dataTransfer.files[0])
                                }}
                                className={cn(
                                    'flex h-28 w-full flex-col items-center justify-center gap-1 rounded-md border-2 border-dashed text-sm transition-colors',
                                    dragging ? 'border-primary bg-primary/10' : 'hover:bg-accent/50'
                                )}
                            >
                                <FileJson className="h-6 w-6 text-muted-foreground" />
                                <span className="font-medium">{t('profileImport.choose')}</span>
                                <span className="text-xs text-muted-foreground">{t('profileImport.drop')}</span>
                            </button>

                            <div className="relative text-center text-xs text-muted-foreground">
                                <span className="bg-background px-2">{t('profileImport.or')}</span>
                            </div>

                            <textarea
                                value={text}
                                onChange={(e) => setText(e.target.value)}
                                placeholder={t('profileImport.paste')}
                                className="h-36 w-full resize-none rounded-md border bg-background px-3 py-2 font-mono text-xs outline-none focus:ring-1 focus:ring-ring"
                            />
                        </div>
                    )}

                    {state.kind === 'busy' && (
                        <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
                            <Loader2 className="h-4 w-4 animate-spin" />
                            {t('profileImport.importing')}
                        </div>
                    )}

                    {state.kind === 'exists' && (
                        <div className="flex gap-3 rounded-md border border-status-warning/40 bg-status-warning/10 p-3 text-sm">
                            <AlertTriangle className="h-5 w-5 shrink-0 text-status-warning" />
                            <div>
                                <div className="font-medium">{t('profileImport.exists.title', { key: state.key })}</div>
                                <div className="text-muted-foreground">{t('profileImport.exists.text')}</div>
                            </div>
                        </div>
                    )}

                    {state.kind === 'error' && (
                        <div className="space-y-3">
                            <div className="flex gap-3 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm">
                                <AlertCircle className="h-5 w-5 shrink-0 text-destructive" />
                                <div>
                                    <div className="font-medium">{state.title}</div>
                                    <div className="text-muted-foreground">{state.message}</div>
                                </div>
                            </div>
                            {state.issues.length > 0 && <IssueList issues={state.issues} />}
                        </div>
                    )}

                    {state.kind === 'done' && (
                        <div className="space-y-3">
                            <div className="flex gap-3 rounded-md border border-status-online/40 bg-status-online/10 p-3 text-sm">
                                <CheckCircle2 className="h-5 w-5 shrink-0 text-status-online" />
                                <div className="font-medium">
                                    {state.overwritten
                                        ? t('profileImport.overwritten', { key: state.key })
                                        : t('profileImport.done', { key: state.key })}
                                </div>
                            </div>
                            {state.warnings.length > 0 && (
                                <>
                                    <div className="flex items-center gap-1 text-sm text-status-warning">
                                        <AlertTriangle className="h-4 w-4" />
                                        {t('profileImport.withWarnings')}
                                    </div>
                                    <IssueList issues={state.warnings} />
                                </>
                            )}
                        </div>
                    )}
                </div>

                <DialogFooter className="gap-2 sm:gap-0">
                    {state.kind === 'input' && (
                        <>
                            <Button variant="outline" onClick={() => handleOpenChange(false)}>
                                {t('common.cancel')}
                            </Button>
                            <Button onClick={() => void submit(text, false)} disabled={!text.trim()}>
                                <Upload className="h-4 w-4" />
                                {t('profileImport.submit')}
                            </Button>
                        </>
                    )}
                    {state.kind === 'exists' && (
                        <>
                            <Button variant="outline" onClick={reset}>
                                {t('common.back')}
                            </Button>
                            <Button variant="destructive" onClick={() => void submit(pending.current, true)}>
                                {t('profileImport.overwrite')}
                            </Button>
                        </>
                    )}
                    {state.kind === 'error' && (
                        <>
                            <Button variant="outline" onClick={reset}>
                                {t('common.back')}
                            </Button>
                            <Button onClick={() => handleOpenChange(false)}>{t('common.close')}</Button>
                        </>
                    )}
                    {state.kind === 'done' && (
                        <>
                            <Button variant="outline" onClick={reset}>
                                {t('profileImport.another')}
                            </Button>
                            <Button onClick={() => handleOpenChange(false)}>{t('common.close')}</Button>
                        </>
                    )}
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}

function IssueList({ issues }: { issues: SchemaIssue[] }) {
    const { t } = useTranslation()
    return (
        <div className="max-h-60 space-y-1 overflow-y-auto rounded-md border p-2 text-xs">
            {issues.slice(0, MAX_SHOWN).map((issue, i) => (
                <div key={i}>
                    <span className="font-mono text-muted-foreground">{issue.path || '(root)'}:</span> {issue.message}
                </div>
            ))}
            {issues.length > MAX_SHOWN && (
                <div className="text-muted-foreground">{t('catalog.moreIssues', { count: issues.length - MAX_SHOWN })}</div>
            )}
        </div>
    )
}