'use client'

import { useEffect, useRef, useState } from 'react'
import { Upload, Trash2, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@lib/api'
import { useTranslation } from '@/messages'
import { useErrorMessage } from '@lib/hooks'
import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'
import { Label } from '@components/ui/label'
import {
    Dialog,
    DialogContent,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@components/ui/dialog'
import { VendorLogo } from './VendorLogo'

// =============================================================================
// ТИПЫ
// =============================================================================

export interface EditableVendor {
    code: string
    name: string
    description?: { en: string; ru: string }
    website?: string
    iconUrl: string | null
}

interface EditVendorDialogProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    vendor: EditableVendor
    onSaved: () => void
}

// =============================================================================
// КОМПОНЕНТ
// =============================================================================

export function EditVendorDialog({
                                     open,
                                     onOpenChange,
                                     vendor,
                                     onSaved,
                                 }: EditVendorDialogProps) {
    const { t } = useTranslation()
    const translateError = useErrorMessage()
    const fileInputRef = useRef<HTMLInputElement>(null)

    const [name, setName] = useState('')
    const [descriptionRu, setDescriptionRu] = useState('')
    const [descriptionEn, setDescriptionEn] = useState('')
    const [website, setWebsite] = useState('')
    const [iconUrl, setIconUrl] = useState<string | null>(null)
    const [busy, setBusy] = useState(false)
    const [uploadingIcon, setUploadingIcon] = useState(false)

    // Сброс при каждом открытии
    useEffect(() => {
        if (open) {
            setName(vendor.name)
            setDescriptionRu(vendor.description?.ru ?? '')
            setDescriptionEn(vendor.description?.en ?? '')
            setWebsite(vendor.website ?? '')
            setIconUrl(vendor.iconUrl)
        }
    }, [open, vendor])

    // ===========================================================================
    // ИКОНКА
    // ===========================================================================

    async function handleIconSelected(e: React.ChangeEvent<HTMLInputElement>) {
        const file = e.target.files?.[0]
        if (!file) return

        setUploadingIcon(true)
        try {
            const formData = new FormData()
            formData.append('file', file)

            const result = await api.post<{ iconUrl: string }>(
                `/api/profiles/vendors/${encodeURIComponent(vendor.code)}/icon`,
                formData,
                { multipart: true }
            )

            setIconUrl(result.iconUrl)
            toast.success(t('vendor.iconUploaded'))
        } catch (e) {
            toast.error(translateError(e))
        } finally {
            setUploadingIcon(false)
            if (fileInputRef.current) fileInputRef.current.value = ''
        }
    }

    async function handleIconDelete() {
        if (!confirm(t('vendor.iconDeleteConfirm'))) return

        try {
            await api.delete(
                `/api/profiles/vendors/${encodeURIComponent(vendor.code)}/icon`
            )
            setIconUrl(null)
            toast.success(t('vendor.iconDeleted'))
        } catch (e) {
            toast.error(translateError(e))
        }
    }

    // ===========================================================================
    // СОХРАНЕНИЕ
    // ===========================================================================

    async function handleSave() {
        if (!name.trim()) {
            toast.error(t('vendor.nameRequired'))
            return
        }

        setBusy(true)
        try {
            const hasDescription = descriptionRu.trim() && descriptionEn.trim()

            await api.put(
                `/api/profiles/vendors/${encodeURIComponent(vendor.code)}/meta`,
                {
                    name: name.trim(),
                    description: hasDescription
                        ? { ru: descriptionRu.trim(), en: descriptionEn.trim() }
                        : undefined,
                    website: website.trim() || '',
                }
            )

            toast.success(t('vendor.saved'))
            onSaved()
            onOpenChange(false)
        } catch (e) {
            toast.error(translateError(e))
        } finally {
            setBusy(false)
        }
    }

    // ===========================================================================
    // РЕНДЕР
    // ===========================================================================

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-auto">
                <DialogHeader>
                    <DialogTitle>{t('vendor.editTitle')}</DialogTitle>
                </DialogHeader>

                <div className="space-y-4 py-2">
                    {/* Логотип */}
                    <div className="space-y-2">
                        <Label>{t('vendor.icon')}</Label>
                        <div className="flex items-center gap-4">
                            <VendorLogo
                                code={vendor.code}
                                name={name || vendor.name}
                                iconUrl={iconUrl}
                                size="lg"
                            />

                            <div className="flex flex-col gap-2">
                                <input
                                    ref={fileInputRef}
                                    type="file"
                                    accept="image/png,image/jpeg,image/svg+xml,image/webp,image/gif"
                                    onChange={handleIconSelected}
                                    className="hidden"
                                />
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => fileInputRef.current?.click()}
                                    disabled={uploadingIcon}
                                >
                                    {uploadingIcon ? (
                                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                        <Upload className="h-3.5 w-3.5" />
                                    )}
                                    {iconUrl ? t('vendor.iconReplace') : t('vendor.iconUpload')}
                                </Button>
                                {iconUrl && (
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        onClick={handleIconDelete}
                                        className="text-destructive hover:text-destructive"
                                    >
                                        <Trash2 className="h-3.5 w-3.5" />
                                        {t('vendor.iconDelete')}
                                    </Button>
                                )}
                                <p className="text-xs text-muted-foreground">
                                    {t('vendor.iconHint')}
                                </p>
                            </div>
                        </div>
                    </div>

                    {/* Имя */}
                    <div className="space-y-2">
                        <Label htmlFor="vendor-name">{t('vendor.name')}</Label>
                        <Input
                            id="vendor-name"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            autoFocus
                        />
                    </div>

                    {/* Описание RU */}
                    <div className="space-y-2">
                        <Label htmlFor="vendor-desc-ru">{t('vendor.descriptionRu')}</Label>
                        <Input
                            id="vendor-desc-ru"
                            value={descriptionRu}
                            onChange={(e) => setDescriptionRu(e.target.value)}
                            placeholder={t('vendor.descriptionPlaceholder')}
                        />
                    </div>

                    {/* Описание EN */}
                    <div className="space-y-2">
                        <Label htmlFor="vendor-desc-en">{t('vendor.descriptionEn')}</Label>
                        <Input
                            id="vendor-desc-en"
                            value={descriptionEn}
                            onChange={(e) => setDescriptionEn(e.target.value)}
                            placeholder={t('vendor.descriptionPlaceholder')}
                        />
                    </div>

                    {/* Сайт */}
                    <div className="space-y-2">
                        <Label htmlFor="vendor-website">{t('vendor.website')}</Label>
                        <Input
                            id="vendor-website"
                            type="url"
                            value={website}
                            onChange={(e) => setWebsite(e.target.value)}
                            placeholder="https://example.com"
                        />
                    </div>
                </div>

                <DialogFooter>
                    <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
                        {t('common.cancel')}
                    </Button>
                    <Button onClick={() => void handleSave()} disabled={busy || !name.trim()}>
                        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                        {t('common.save')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}