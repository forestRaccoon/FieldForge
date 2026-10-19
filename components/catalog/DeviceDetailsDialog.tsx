'use client'

import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, ChevronRight, Download, Loader2, ScanSearch, Trash2, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { PROTOCOL_INFO, type SchemaIssue, type VendorModelInfo } from '@core/models'
import { localize } from '@core/values'
import { catalogApi } from '@lib/api'
import { confirmAction } from '@lib/stores'
import { useErrorToast } from '@lib/hooks'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { Label } from '@components/ui/label'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { DeviceImage } from './DeviceImage'
import { ManualsSection } from './ManualsSection'
import { TemplatesSection } from './TemplatesSection'
import { ProfileCheckDialog } from './ProfileCheckDialog'

interface DeviceDetailsDialogProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    model: VendorModelInfo | null
    onChanged: () => void
}

export function DeviceDetailsDialog({ open, onOpenChange, model, onChanged }: DeviceDetailsDialogProps) {
    const { t, tp, locale } = useTranslation()
    const [checking, setChecking] = useState(false)
    const showError = useErrorToast()
    const fileRef = useRef<HTMLInputElement>(null)

    const [imageUrl, setImageUrl] = useState<string | null>(null)
    const [uploading, setUploading] = useState(false)
    const [busyKey, setBusyKey] = useState<string | null>(null)
    const [expanded, setExpanded] = useState<string | null>(null)
    const [warnings, setWarnings] = useState<Record<string, SchemaIssue[]>>({})

    useEffect(() => {
        setImageUrl(model?.imageUrl ?? null)
        setExpanded(null)
    }, [model?.code, model?.imageUrl])

    async function handleImage(e: React.ChangeEvent<HTMLInputElement>) {
        const file = e.target.files?.[0]
        if (fileRef.current) fileRef.current.value = ''
        if (!file || !model) return
        setUploading(true)
        try {
            const { imageUrl: url } = await catalogApi.uploadModelImage(model.code, file)
            setImageUrl(url)
            toast.success(t('model.imageUploaded'))
            onChanged()
        } catch (err) {
            showError(err)
        } finally {
            setUploading(false)
        }
    }

    async function deleteImage() {
        if (!model) return
        const ok = await confirmAction({
            title: t('model.imageDelete'),
            description: t('model.imageDeleteConfirm'),
            confirmText: t('common.delete'),
            destructive: true,
        })
        if (!ok) return
        try {
            await catalogApi.deleteModelImage(model.code)
            setImageUrl(null)
            toast.success(t('model.imageDeleted'))
            onChanged()
        } catch (err) {
            showError(err)
        }
    }

    async function toggleWarnings(key: string) {
        if (expanded === key) {
            setExpanded(null)
            return
        }
        setExpanded(key)
        if (warnings[key]) return
        try {
            const { warnings: list } = await catalogApi.profile(key)
            setWarnings((w) => ({ ...w, [key]: list }))
        } catch (err) {
            showError(err)
        }
    }

    async function exportVersion(key: string) {
        try {
            await catalogApi.exportProfile(key)
        } catch (err) {
            showError(err)
        }
    }

    async function deleteVersion(key: string) {
        const ok = await confirmAction({
            title: t('model.deleteVersion'),
            description: t('model.deleteConfirm', { key }),
            confirmText: t('common.delete'),
            destructive: true,
        })
        if (!ok) return
        setBusyKey(key)
        try {
            await catalogApi.deleteProfile(key)
            toast.success(t('model.deleted', { key }))
            if ((model?.versions.length ?? 0) <= 1) onOpenChange(false)
            onChanged()
        } catch (err) {
            showError(err)
        } finally {
            setBusyKey(null)
        }
    }

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="flex max-h-[90vh] flex-col overflow-hidden sm:max-w-2xl">
                <DialogHeader>
                    <DialogTitle>{model?.model ?? ''}</DialogTitle>
                    {model && (
                        <DialogDescription>
                            {model.vendor} · {localize(model.type, locale)} · <span className="font-mono">{model.code}</span>
                        </DialogDescription>
                    )}
                </DialogHeader>

                <div className="-mx-6 flex-1 space-y-6 overflow-y-auto px-6 py-1">
                    <div className="space-y-2">
                        <Label>{t('model.image')}</Label>
                        <div className="flex items-start gap-4">
                            <DeviceImage code={model?.code ?? ''} name={model?.model ?? ''} imageUrl={imageUrl} size="lg" />
                            <div className="flex min-w-0 flex-col gap-2">
                                <input
                                    ref={fileRef}
                                    type="file"
                                    accept="image/png,image/jpeg,image/svg+xml,image/webp,image/gif"
                                    className="hidden"
                                    onChange={handleImage}
                                />
                                <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()} disabled={uploading}>
                                    {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                                    {imageUrl ? t('model.imageReplace') : t('model.imageUpload')}
                                </Button>
                                {imageUrl && (
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        className="text-destructive hover:text-destructive"
                                        onClick={() => void deleteImage()}
                                    >
                                        <Trash2 className="h-3.5 w-3.5" />
                                        {t('model.imageDelete')}
                                    </Button>
                                )}
                                <p className="text-xs text-muted-foreground">{t('model.imageHint')}</p>
                            </div>
                        </div>
                    </div>

                    {model && <ManualsSection code={model.code} versions={model.versions.map((v) => v.version)} />}

                    {model && <TemplatesSection code={model.code} versions={model.versions.map((v) => v.version)} />}

                    {model && (
                        <div className="space-y-2">
                            <Label>{t('check.section')}</Label>
                            <div className="flex items-center gap-3 rounded-md border px-3 py-2">
                                <p className="min-w-0 flex-1 text-xs text-muted-foreground">{t('check.sectionHint')}</p>
                                <Button variant="outline" size="sm" onClick={() => setChecking(true)}>
                                    <ScanSearch className="h-3.5 w-3.5" />
                                    {t('check.open')}
                                </Button>
                            </div>
                            <ProfileCheckDialog
                                open={checking}
                                onOpenChange={setChecking}
                                code={model.code}
                                versions={model.versions.map((v) => v.version)}
                            />
                        </div>
                    )}

                    <div className="space-y-2">
                        <Label>{t('model.versions')}</Label>
                        <div className="divide-y rounded-md border">
                            {(model?.versions ?? []).map((v, index) => (
                                <div key={v.key}>
                                    <div className="flex items-center gap-2 px-3 py-2 hover:bg-accent/30">
                                        <div className="min-w-0 flex-1">
                                            <div className="flex items-center gap-2">
                                                <span className="font-mono text-sm">v{v.version}</span>
                                                {index === 0 && (
                                                    <span className="rounded bg-primary/15 px-1.5 text-[10px] text-primary">
                                                        {t('model.latest')}
                                                    </span>
                                                )}
                                            </div>
                                            <div className="truncate text-xs text-muted-foreground">
                                                {v.protocols.map((p) => PROTOCOL_INFO[p].label).join(', ')}
                                            </div>
                                        </div>
                                        {v.warningCount > 0 && (
                                            <button
                                                type="button"
                                                onClick={() => void toggleWarnings(v.key)}
                                                className="flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-xs text-status-warning hover:bg-status-warning/10"
                                            >
                                                <AlertTriangle className="h-3 w-3" />
                                                {tp('catalog.warnings', v.warningCount)}
                                                <ChevronRight
                                                    className={cn('h-3 w-3 transition-transform', expanded === v.key && 'rotate-90')}
                                                />
                                            </button>
                                        )}
                                        <Button
                                            variant="ghost"
                                            size="icon"
                                            className="h-7 w-7"
                                            onClick={() => void exportVersion(v.key)}
                                            title={t('model.export')}
                                        >
                                            <Download className="h-3.5 w-3.5" />
                                        </Button>
                                        <Button
                                            variant="ghost"
                                            size="icon"
                                            className="h-7 w-7 text-destructive hover:text-destructive"
                                            onClick={() => void deleteVersion(v.key)}
                                            disabled={busyKey === v.key}
                                            title={t('model.deleteVersion')}
                                        >
                                            {busyKey === v.key ? (
                                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                            ) : (
                                                <Trash2 className="h-3.5 w-3.5" />
                                            )}
                                        </Button>
                                    </div>
                                    {expanded === v.key && (
                                        <div className="space-y-1 bg-muted/30 px-3 py-2 text-xs">
                                            {!warnings[v.key] ? (
                                                <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
                                            ) : warnings[v.key].length === 0 ? (
                                                <span className="text-muted-foreground">{t('model.noWarnings')}</span>
                                            ) : (
                                                warnings[v.key].map((w, i) => (
                                                    <div key={i}>
                                                        <span className="font-mono text-muted-foreground">{w.path}:</span> {w.message}
                                                    </div>
                                                ))
                                            )}
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    </div>
                </div>

                <DialogFooter>
                    <Button variant="outline" onClick={() => onOpenChange(false)}>
                        {t('common.close')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}