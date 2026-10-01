'use client'

import { useEffect, useRef, useState } from 'react'
import { Loader2, Trash2, Upload } from 'lucide-react'
import { toast } from 'sonner'
import type { VendorSummary } from '@core/models'
import { catalogApi } from '@lib/api'
import { confirmAction } from '@lib/stores'
import { useErrorToast } from '@lib/hooks'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { FormField } from '@components/setup/FormField'
import { VendorLogo } from './VendorLogo'

interface EditVendorDialogProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    vendor: VendorSummary
    onSaved: () => void
}

function isUrl(value: string): boolean {
    try {
        const u = new URL(value)
        return u.protocol === 'http:' || u.protocol === 'https:'
    } catch {
        return false
    }
}

export function EditVendorDialog({ open, onOpenChange, vendor, onSaved }: EditVendorDialogProps) {
    const { t } = useTranslation()
    const showError = useErrorToast()
    const fileRef = useRef<HTMLInputElement>(null)

    const [name, setName] = useState('')
    const [descRu, setDescRu] = useState('')
    const [descEn, setDescEn] = useState('')
    const [website, setWebsite] = useState('')
    const [iconUrl, setIconUrl] = useState<string | null>(null)
    const [busy, setBusy] = useState(false)
    const [uploading, setUploading] = useState(false)

    // Поля заполняются только при открытии: перерисовки страницы не стирают введённое
    const wasOpen = useRef(false)
    useEffect(() => {
        if (open && !wasOpen.current) {
            setName(vendor.name)
            setDescRu(vendor.description?.ru ?? '')
            setDescEn(vendor.description?.en ?? '')
            setWebsite(vendor.website ?? '')
            setIconUrl(vendor.iconUrl)
        }
        wasOpen.current = open
    }, [open, vendor])

    const websiteError = website.trim() && !isUrl(website.trim()) ? t('vendor.websiteInvalid') : undefined
    const nameError = name.trim() ? undefined : t('vendor.nameRequired')

    async function save() {
        if (nameError || websiteError) return
        const ru = descRu.trim()
        const en = descEn.trim()
        setBusy(true)
        try {
            await catalogApi.saveVendorMeta(vendor.code, {
                name: name.trim(),
                ...(ru || en ? { description: { ru: ru || en, en: en || ru } } : {}),
                website: website.trim(),
            })
            toast.success(t('vendor.saved'))
            onSaved()
            onOpenChange(false)
        } catch (e) {
            showError(e)
        } finally {
            setBusy(false)
        }
    }

    async function uploadIcon(e: React.ChangeEvent<HTMLInputElement>) {
        const file = e.target.files?.[0]
        if (fileRef.current) fileRef.current.value = ''
        if (!file) return
        setUploading(true)
        try {
            const { iconUrl: url } = await catalogApi.uploadVendorIcon(vendor.code, file)
            setIconUrl(url)
            toast.success(t('vendor.logoUploaded'))
            onSaved()
        } catch (err) {
            showError(err)
        } finally {
            setUploading(false)
        }
    }

    async function deleteIcon() {
        const ok = await confirmAction({
            title: t('vendor.logoDelete'),
            description: t('vendor.logoDeleteConfirm'),
            confirmText: t('common.delete'),
            destructive: true,
        })
        if (!ok) return
        try {
            await catalogApi.deleteVendorIcon(vendor.code)
            setIconUrl(null)
            toast.success(t('vendor.logoDeleted'))
            onSaved()
        } catch (err) {
            showError(err)
        }
    }

    return (
        <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
            <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle>{t('vendor.editTitle')}</DialogTitle>
                </DialogHeader>

                <form
                    id="vendor-form"
                    className="space-y-4"
                    onSubmit={(e) => {
                        e.preventDefault()
                        void save()
                    }}
                >
                    <FormField label={t('vendor.logo')} hint={t('vendor.logoHint')}>
                        <div className="flex items-center gap-4">
                            <VendorLogo code={vendor.code} name={name || vendor.name} iconUrl={iconUrl} size="lg" />
                            <div className="flex flex-col gap-2">
                                <input
                                    ref={fileRef}
                                    type="file"
                                    accept="image/png,image/jpeg,image/svg+xml,image/webp,image/gif"
                                    className="hidden"
                                    onChange={uploadIcon}
                                />
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => fileRef.current?.click()}
                                    disabled={uploading}
                                >
                                    {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                                    {iconUrl ? t('vendor.logoReplace') : t('vendor.logoUpload')}
                                </Button>
                                {iconUrl && (
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        className="text-destructive hover:text-destructive"
                                        onClick={() => void deleteIcon()}
                                    >
                                        <Trash2 className="h-3.5 w-3.5" />
                                        {t('vendor.logoDelete')}
                                    </Button>
                                )}
                            </div>
                        </div>
                    </FormField>

                    <FormField label={t('vendor.name')} htmlFor="vendor-name" error={nameError}>
                        <Input
                            id="vendor-name"
                            autoFocus
                            value={name}
                            maxLength={100}
                            onChange={(e) => setName(e.target.value)}
                            className={cn(nameError && 'border-destructive')}
                        />
                    </FormField>

                    <FormField label={t('vendor.descriptionRu')} htmlFor="vendor-ru">
                        <Input
                            id="vendor-ru"
                            value={descRu}
                            onChange={(e) => setDescRu(e.target.value)}
                            placeholder={t('vendor.descriptionPlaceholder')}
                        />
                    </FormField>
                    <FormField label={t('vendor.descriptionEn')} htmlFor="vendor-en" hint={t('vendor.descriptionHint')}>
                        <Input
                            id="vendor-en"
                            value={descEn}
                            onChange={(e) => setDescEn(e.target.value)}
                            placeholder={t('vendor.descriptionPlaceholder')}
                        />
                    </FormField>

                    <FormField label={t('vendor.website')} htmlFor="vendor-site" error={websiteError}>
                        <Input
                            id="vendor-site"
                            type="url"
                            value={website}
                            onChange={(e) => setWebsite(e.target.value)}
                            placeholder="https://example.com"
                            className={cn(websiteError && 'border-destructive')}
                        />
                    </FormField>
                </form>

                <DialogFooter>
                    <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
                        {t('common.cancel')}
                    </Button>
                    <Button type="submit" form="vendor-form" disabled={busy || Boolean(nameError || websiteError)}>
                        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                        {t('common.save')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}