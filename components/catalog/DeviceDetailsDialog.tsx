'use client'

import { useEffect, useRef, useState } from 'react'
import { Download, Loader2, Trash2, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { api, encodeProfileKey } from '@lib/api'
import { useTranslation } from '@/messages'
import { useErrorMessage } from '@lib/hooks'
import { Button } from '@components/ui/button'
import { Label } from '@components/ui/label'
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@components/ui/dialog'
import { DeviceImage } from './DeviceImage'
import type { VendorModelSummary } from './DeviceCard'

// =============================================================================
// ТИПЫ
// =============================================================================

interface DeviceDetailsDialogProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    model: VendorModelSummary | null
    onChanged: () => void
}

// =============================================================================
// КОМПОНЕНТ
// =============================================================================

export function DeviceDetailsDialog({
                                        open,
                                        onOpenChange,
                                        model,
                                        onChanged,
                                    }: DeviceDetailsDialogProps) {
    const { t, locale } = useTranslation()
    const translateError = useErrorMessage()
    const fileInputRef = useRef<HTMLInputElement>(null)

    const [imageUrl, setImageUrl] = useState<string | null>(null)
    const [uploading, setUploading] = useState(false)
    const [busyKey, setBusyKey] = useState<string | null>(null)

    // Синхронизируем картинку при смене модели (открытие диалога для другой плитки)
    useEffect(() => {
        setImageUrl(model?.imageUrl ?? null)
    }, [model?.code])

    // ===========================================================================
    // ИЗОБРАЖЕНИЕ
    // ===========================================================================

    async function handleImageSelected(e: React.ChangeEvent<HTMLInputElement>) {
        const file = e.target.files?.[0]
        if (!file || !model) return

        setUploading(true)
        try {
            const formData = new FormData()
            formData.append('file', file)

            const result = await api.post<{ imageUrl: string }>(
                `/api/profiles/models/${encodeURIComponent(model.code)}/image`,
                formData,
                { multipart: true }
            )

            setImageUrl(result.imageUrl)
            toast.success(t('device.imageUploaded'))
            onChanged()
        } catch (err) {
            toast.error(translateError(err))
        } finally {
            setUploading(false)
            if (fileInputRef.current) fileInputRef.current.value = ''
        }
    }

    async function handleImageDelete() {
        if (!model) return
        if (!confirm(t('device.imageDeleteConfirm'))) return

        try {
            await api.delete(
                `/api/profiles/models/${encodeURIComponent(model.code)}/image`
            )
            setImageUrl(null)
            toast.success(t('device.imageDeleted'))
            onChanged()
        } catch (err) {
            toast.error(translateError(err))
        }
    }

    // ===========================================================================
    // ВЕРСИИ
    // ===========================================================================

    async function handleExport(key: string) {
        try {
            const response = await fetch(
                `/api/profiles/${encodeProfileKey(key)}/export`
            )
            if (!response.ok) throw new Error(String(response.status))

            const blob = await response.blob()
            const url = URL.createObjectURL(blob)
            const a = document.createElement('a')
            a.href = url
            a.download = `${key.replace(/[^a-z0-9.@-]/gi, '_')}.json`
            document.body.appendChild(a)
            a.click()
            document.body.removeChild(a)
            URL.revokeObjectURL(url)

            toast.success(t('catalog.exported'))
        } catch (err) {
            toast.error(translateError(err))
        }
    }

    async function handleDelete(key: string) {
        if (!confirm(t('catalog.delete.confirm', { key }))) return

        setBusyKey(key)
        try {
            await api.delete(`/api/profiles/${encodeProfileKey(key)}`)
            toast.success(t('catalog.deleted', { key }))
            onChanged()
        } catch (err) {
            toast.error(translateError(err))
        } finally {
            setBusyKey(null)
        }
    }

    // ===========================================================================
    // РЕНДЕР
    // ===========================================================================

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-hidden flex flex-col">
                <DialogHeader>
                    <DialogTitle>{model?.model ?? ''}</DialogTitle>
                    {model && (
                        <DialogDescription>
                            {model.type[locale]} · {model.code}
                        </DialogDescription>
                    )}
                </DialogHeader>

                <div className="flex-1 overflow-auto space-y-6 py-2">
                    {/* Изображение */}
                    <div className="space-y-2">
                        <Label>{t('device.image')}</Label>
                        <div className="flex items-start gap-4">
                            <DeviceImage
                                code={model?.code ?? ''}
                                name={model?.model ?? ''}
                                imageUrl={imageUrl}
                                size="lg"
                            />

                            <div className="flex flex-col gap-2 min-w-0">
                                <input
                                    ref={fileInputRef}
                                    type="file"
                                    accept="image/png,image/jpeg,image/svg+xml,image/webp,image/gif"
                                    onChange={handleImageSelected}
                                    className="hidden"
                                />
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => fileInputRef.current?.click()}
                                    disabled={uploading}
                                >
                                    {uploading ? (
                                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                        <Upload className="h-3.5 w-3.5" />
                                    )}
                                    {imageUrl
                                        ? t('device.imageReplace')
                                        : t('device.imageUpload')}
                                </Button>

                                {imageUrl && (
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => void handleImageDelete()}
                                        className="text-destructive hover:text-destructive"
                                    >
                                        <Trash2 className="h-3.5 w-3.5" />
                                        {t('device.imageDelete')}
                                    </Button>
                                )}

                                <p className="text-xs text-muted-foreground">
                                    {t('device.imageHint')}
                                </p>
                            </div>
                        </div>
                    </div>

                    {/* Версии */}
                    <div className="space-y-2">
                        <Label>{t('device.versions')}</Label>
                        <div className="border rounded-md divide-y">
                            {(model?.versions ?? []).map((v) => (
                                <div
                                    key={v.key}
                                    className="flex items-center justify-between gap-2 py-2 px-3 hover:bg-accent/30"
                                >
                                    <div className="flex items-center gap-3 min-w-0 flex-1">
                                        <span className="font-mono text-sm shrink-0">
                                            v{v.version}
                                        </span>
                                        <span className="text-muted-foreground text-xs truncate">
                                            {v.protocols.join(', ')}
                                        </span>
                                    </div>

                                    <div className="flex items-center gap-1 shrink-0">
                                        <Button
                                            variant="ghost"
                                            size="icon"
                                            className="h-7 w-7"
                                            onClick={() => void handleExport(v.key)}
                                            title={t('catalog.export')}
                                            disabled={busyKey === v.key}
                                        >
                                            <Download className="h-3.5 w-3.5" />
                                        </Button>
                                        <Button
                                            variant="ghost"
                                            size="icon"
                                            className="h-7 w-7 text-destructive hover:text-destructive"
                                            onClick={() => void handleDelete(v.key)}
                                            title={t('common.delete')}
                                            disabled={busyKey === v.key}
                                        >
                                            {busyKey === v.key ? (
                                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                            ) : (
                                                <Trash2 className="h-3.5 w-3.5" />
                                            )}
                                        </Button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>

                <DialogFooter className="shrink-0">
                    <Button variant="outline" onClick={() => onOpenChange(false)}>
                        {t('common.close')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}