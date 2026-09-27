'use client'

import { useRef, useState } from 'react'
import { Upload, FileJson, AlertCircle, Check } from 'lucide-react'
import { toast } from 'sonner'
import { api, ApiClientError } from '@lib/api'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import {
    Dialog,
    DialogContent,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogDescription,
} from '@components/ui/dialog'

// =============================================================================
// ТИПЫ
// =============================================================================

interface ImportProfileDialogProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    onImported: () => void
}

interface ImportResult {
    profile: {
        id: string
        code: string
        version: string
        vendor: string
        model: string
    }
    overwritten: boolean
}

interface ConflictInfo {
    type: 'code' | 'id'
    newKey: string
    existingKey: string
    message: string
}

type DialogState =
    | { kind: 'input' }
    | { kind: 'preview'; json: string; fileName?: string }
    | { kind: 'importing' }
    | { kind: 'confirm-overwrite'; json: string; message: string }
    | { kind: 'conflict'; conflicts: ConflictInfo[]; message: string }
    | {
    kind: 'error'
    message: string
    details?: Array<{ path: string; message: string }>
}

// =============================================================================
// КОМПОНЕНТ
// =============================================================================

export function ImportProfileDialog({
                                        open,
                                        onOpenChange,
                                        onImported,
                                    }: ImportProfileDialogProps) {
    const { t } = useTranslation()
    const fileInputRef = useRef<HTMLInputElement>(null)

    const [state, setState] = useState<DialogState>({ kind: 'input' })
    const [pastedText, setPastedText] = useState('')

    // ===========================================================================
    // СБРОС ПРИ ОТКРЫТИИ
    // ===========================================================================

    function reset() {
        setState({ kind: 'input' })
        setPastedText('')
        if (fileInputRef.current) fileInputRef.current.value = ''
    }

    function handleOpenChange(next: boolean) {
        if (!next) reset()
        onOpenChange(next)
    }

    // ===========================================================================
    // ВЫБОР ФАЙЛА
    // ===========================================================================

    async function handleFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
        const file = e.target.files?.[0]
        if (!file) return

        try {
            const text = await file.text()
            setState({ kind: 'preview', json: text, fileName: file.name })
        } catch (err) {
            setState({
                kind: 'error',
                message: `${t('import.readError')}: ${(err as Error).message}`,
            })
        }
    }

    function handlePaste() {
        if (!pastedText.trim()) {
            toast.error(t('import.pasteError'))
            return
        }
        setState({ kind: 'preview', json: pastedText })
    }

    // ===========================================================================
    // ИМПОРТ
    // ===========================================================================

    async function performImport(json: string, allowOverwrite: boolean) {
        setState({ kind: 'importing' })

        try {
            const result = await api.post<ImportResult>('/api/profiles', {
                profile: json,
                overwrite: allowOverwrite,
            })

            const key = `${result.profile.code}@${result.profile.version}`
            toast.success(
                result.overwritten
                    ? t('import.overwritten', { key })
                    : t('import.imported', { key })
            )

            onImported()
            handleOpenChange(false)
        } catch (e) {
            if (e instanceof ApiClientError) {
                if (e.type === 'conflict') {
                    const details = e.details as
                        | { conflicts?: ConflictInfo[] }
                        | ConflictInfo[]
                        | undefined

                    if (Array.isArray(details)) {
                        setState({ kind: 'conflict', conflicts: details, message: e.message })
                        return
                    }

                    setState({ kind: 'confirm-overwrite', json, message: e.message })
                    return
                }

                if (e.type === 'schema' || e.type === 'bad-request') {
                    const details = e.details as
                        | Array<{ path: string; message: string }>
                        | undefined
                    setState({ kind: 'error', message: e.message, details })
                    return
                }

                setState({ kind: 'error', message: e.message })
                return
            }

            setState({ kind: 'error', message: (e as Error).message ?? 'Error' })
        }
    }

    // ===========================================================================
    // РЕНДЕР
    // ===========================================================================

    return (
        <Dialog open={open} onOpenChange={handleOpenChange}>
            <DialogContent className="sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle>{t('import.title')}</DialogTitle>
                    {state.kind === 'input' && (
                        <DialogDescription>{t('import.description')}</DialogDescription>
                    )}
                </DialogHeader>

                {/* ВВОД */}
                {state.kind === 'input' && (
                    <div className="space-y-4 py-2">
                        <input
                            ref={fileInputRef}
                            type="file"
                            accept=".json,application/json"
                            onChange={handleFileSelected}
                            className="hidden"
                        />

                        <Button
                            variant="outline"
                            className="w-full h-24 flex-col gap-2"
                            onClick={() => fileInputRef.current?.click()}
                        >
                            <FileJson className="h-6 w-6" />
                            {t('import.chooseFile')}
                        </Button>

                        <div className="relative">
                            <div className="absolute inset-0 flex items-center">
                                <div className="w-full border-t" />
                            </div>
                            <div className="relative flex justify-center text-xs">
                <span className="bg-background px-2 text-muted-foreground">
                  {t('import.or')}
                </span>
                            </div>
                        </div>

                        <div className="space-y-2">
              <textarea
                  value={pastedText}
                  onChange={(e) => setPastedText(e.target.value)}
                  placeholder={t('import.pastePlaceholder')}
                  className="w-full h-32 px-3 py-2 text-xs font-mono bg-background border rounded-md resize-none focus:outline-none focus:ring-1 focus:ring-ring"
              />
                            <Button
                                variant="secondary"
                                className="w-full"
                                onClick={handlePaste}
                                disabled={!pastedText.trim()}
                            >
                                {t('import.continue')}
                            </Button>
                        </div>
                    </div>
                )}

                {/* ПРЕВЬЮ */}
                {state.kind === 'preview' && (
                    <div className="space-y-4 py-2">
                        <div className="flex items-center gap-2 text-sm">
                            <FileJson className="h-4 w-4 text-status-online" />
                            <span className="font-medium">
                {state.fileName ?? 'JSON'} — {t('import.ready')}
              </span>
                        </div>
                        <div className="max-h-48 overflow-auto border rounded-md p-2 bg-muted/30">
              <pre className="text-xs font-mono whitespace-pre-wrap break-all">
                {state.json.slice(0, 800)}
                  {state.json.length > 800 && '...'}
              </pre>
                        </div>
                    </div>
                )}

                {/* ИМПОРТ */}
                {state.kind === 'importing' && (
                    <div className="py-8 text-center text-muted-foreground">
                        {t('import.importing')}
                    </div>
                )}

                {/* ПОДТВЕРЖДЕНИЕ ПЕРЕЗАПИСИ */}
                {state.kind === 'confirm-overwrite' && (
                    <div className="space-y-4 py-2">
                        <div className="flex items-start gap-3 p-3 bg-status-warning/10 border border-status-warning/30 rounded">
                            <AlertCircle className="h-5 w-5 text-status-warning shrink-0 mt-0.5" />
                            <div className="text-sm">
                                <div className="font-medium mb-1">{t('import.exists')}</div>
                                <div className="text-muted-foreground">{state.message}</div>
                            </div>
                        </div>
                    </div>
                )}

                {/* КОНФЛИКТ */}
                {state.kind === 'conflict' && (
                    <div className="space-y-4 py-2">
                        <div className="flex items-start gap-3 p-3 bg-destructive/10 border border-destructive/30 rounded">
                            <AlertCircle className="h-5 w-5 text-destructive shrink-0 mt-0.5" />
                            <div className="text-sm">
                                <div className="font-medium mb-1">{state.message}</div>
                                <div className="text-muted-foreground text-xs">
                                    {t('import.cantImport')}
                                </div>
                            </div>
                        </div>
                        <div className="space-y-2 text-xs">
                            {state.conflicts.map((c, i) => (
                                <div key={i} className="p-2 bg-muted rounded">
                                    <div className="font-mono mb-1">{c.type}</div>
                                    <div>{c.message}</div>
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                {/* ОШИБКА */}
                {state.kind === 'error' && (
                    <div className="space-y-4 py-2">
                        <div className="flex items-start gap-3 p-3 bg-destructive/10 border border-destructive/30 rounded">
                            <AlertCircle className="h-5 w-5 text-destructive shrink-0 mt-0.5" />
                            <div className="text-sm">
                                <div className="font-medium">{state.message}</div>
                            </div>
                        </div>
                        {state.details && state.details.length > 0 && (
                            <div className="max-h-48 overflow-auto border rounded-md p-2 space-y-1">
                                {state.details.map((d, i) => (
                                    <div key={i} className="text-xs">
                    <span className="font-mono text-muted-foreground">
                      {d.path || '(root)'}:
                    </span>{' '}
                                        {d.message}
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                )}

                <DialogFooter>
                    {state.kind === 'input' && (
                        <Button variant="outline" onClick={() => handleOpenChange(false)}>
                            {t('common.cancel')}
                        </Button>
                    )}

                    {state.kind === 'preview' && (
                        <>
                            <Button variant="outline" onClick={() => setState({ kind: 'input' })}>
                                {t('import.back')}
                            </Button>
                            <Button onClick={() => void performImport(state.json, false)}>
                                <Upload className="h-4 w-4" />
                                {t('import.import')}
                            </Button>
                        </>
                    )}

                    {state.kind === 'confirm-overwrite' && (
                        <>
                            <Button variant="outline" onClick={() => handleOpenChange(false)}>
                                {t('common.cancel')}
                            </Button>
                            <Button
                                variant="destructive"
                                onClick={() => void performImport(state.json, true)}
                            >
                                <Check className="h-4 w-4" />
                                {t('import.overwrite')}
                            </Button>
                        </>
                    )}

                    {state.kind === 'conflict' && (
                        <Button variant="outline" onClick={() => handleOpenChange(false)}>
                            {t('common.close')}
                        </Button>
                    )}

                    {state.kind === 'error' && (
                        <>
                            <Button
                                variant="outline"
                                onClick={() => {
                                    setState({ kind: 'input' })
                                    setPastedText('')
                                }}
                            >
                                {t('common.retry')}
                            </Button>
                            <Button onClick={() => handleOpenChange(false)}>
                                {t('common.close')}
                            </Button>
                        </>
                    )}
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}