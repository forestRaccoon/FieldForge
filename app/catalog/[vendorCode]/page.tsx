'use client'

import { use, useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { AlertTriangle, ArrowLeft, Loader2, Pencil, RefreshCw, Search, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import type { VendorModelInfo, VendorSummary } from '@core/models'
import { localize } from '@core/values'
import { catalogApi, toClientError } from '@lib/api'
import { confirmAction } from '@lib/stores'
import { useErrorToast } from '@lib/hooks'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'
import { DeviceCard } from '@components/catalog/DeviceCard'
import { DeviceDetailsDialog } from '@components/catalog/DeviceDetailsDialog'
import { EditVendorDialog } from '@components/catalog/EditVendorDialog'
import { VendorLogo } from '@components/catalog/VendorLogo'

export default function VendorPage({ params }: { params: Promise<{ vendorCode: string }> }) {
    const { vendorCode } = use(params)
    const code = decodeURIComponent(vendorCode)
    const router = useRouter()
    const { t, tp, locale } = useTranslation()
    const showError = useErrorToast()

    const [vendor, setVendor] = useState<VendorSummary | null>(null)
    const [models, setModels] = useState<VendorModelInfo[]>([])
    const [loading, setLoading] = useState(true)
    const [editOpen, setEditOpen] = useState(false)
    const [openedCode, setOpenedCode] = useState<string | null>(null)
    const [query, setQuery] = useState('')

    const load = useCallback(async () => {
        setLoading(true)
        try {
            const data = await catalogApi.vendor(code)
            setVendor(data.vendor)
            setModels(data.models)
        } catch (e) {
            showError(e)
            if (toClientError(e).code === 'not-found') router.push('/catalog')
        } finally {
            setLoading(false)
        }
    }, [code, router, showError])

    useEffect(() => {
        void load()
    }, [load])

    const filtered = useMemo(() => {
        const q = query.trim().toLowerCase()
        return q ? models.filter((m) => m.model.toLowerCase().includes(q) || m.code.includes(q)) : models
    }, [models, query])

    if (loading && !vendor) {
        return (
            <div className="flex h-full items-center justify-center gap-2 text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                {t('app.loading')}
            </div>
        )
    }
    if (!vendor) return null

    async function deleteVendor() {
        if (!vendor) return
        const ok = await confirmAction({
            title: t('vendor.delete'),
            description: t('vendor.deleteConfirm', { name: vendor.name, count: tp('count.profiles', vendor.versionsCount) }),
            confirmText: t('common.delete'),
            destructive: true,
        })
        if (!ok) return
        try {
            await catalogApi.deleteVendor(vendor.code)
            toast.success(t('vendor.deleted', { name: vendor.name }))
            router.push('/catalog')
        } catch (e) {
            showError(e)
        }
    }

    const opened = models.find((m) => m.code === openedCode) ?? null

    return (
        <div className="container mx-auto max-w-6xl py-8">
            <div className="mb-6 flex items-start justify-between gap-4">
                <div className="flex min-w-0 items-start gap-4">
                    <Button variant="ghost" size="icon" onClick={() => router.push('/catalog')} title={t('catalog.back')}>
                        <ArrowLeft className="h-4 w-4" />
                    </Button>
                    <VendorLogo code={vendor.code} name={vendor.name} iconUrl={vendor.iconUrl} size="md" />
                    <div className="min-w-0">
                        <h1 className="truncate text-2xl font-semibold">{vendor.name}</h1>
                        {vendor.description && (
                            <p className="mt-1 text-sm text-muted-foreground">{localize(vendor.description, locale)}</p>
                        )}
                        <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                            <span>
                                {tp('count.models', vendor.modelsCount)} · {tp('count.versions', vendor.versionsCount)}
                            </span>
                            {vendor.website && (
                                <a href={vendor.website} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                                    {vendor.website}
                                </a>
                            )}
                        </div>
                    </div>
                </div>
                <div className="flex shrink-0 gap-2">
                    <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
                        <Pencil className="h-3.5 w-3.5" />
                        {t('vendor.edit')}
                    </Button>
                    <Button variant="outline" size="icon" onClick={() => void load()} title={t('common.refresh')}>
                        <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} />
                    </Button>
                    <Button
                        variant="ghost"
                        size="icon"
                        className="text-destructive hover:text-destructive"
                        onClick={() => void deleteVendor()}
                        title={t('vendor.delete')}
                    >
                        <Trash2 className="h-4 w-4" />
                    </Button>
                </div>
            </div>

            {vendor.metaProblem && (
                <div className="mb-4 flex gap-2 rounded-md border border-status-warning/40 bg-status-warning/10 p-3 text-sm">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-status-warning" />
                    {t('catalog.metaProblem', { message: vendor.metaProblem })}
                </div>
            )}

            {models.length > 6 && (
                <div className="relative mb-4 max-w-sm">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('catalog.searchModels')} className="pl-9" />
                </div>
            )}

            {models.length === 0 ? (
                <div className="py-16 text-center text-muted-foreground">{t('catalog.vendorEmpty')}</div>
            ) : filtered.length === 0 ? (
                <div className="py-16 text-center text-sm text-muted-foreground">{t('catalog.noMatches')}</div>
            ) : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {filtered.map((model) => (
                        <DeviceCard key={model.code} model={model} onOpen={() => setOpenedCode(model.code)} />
                    ))}
                </div>
            )}

            <DeviceDetailsDialog
                open={openedCode !== null}
                onOpenChange={(open) => !open && setOpenedCode(null)}
                model={opened}
                onChanged={() => void load()}
            />
            <EditVendorDialog open={editOpen} onOpenChange={setEditOpen} vendor={vendor} onSaved={() => void load()} />
        </div>
    )
}