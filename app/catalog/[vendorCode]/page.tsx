'use client'

import { use, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
    ArrowLeft,
    ChevronRight,
    Download,
    Trash2,
    RefreshCw,
    Pencil,
} from 'lucide-react'
import { toast } from 'sonner'
import { api, encodeProfileKey } from '@lib/api'
import { useTranslation } from '@/messages'
import { useErrorMessage } from '@lib/hooks'
import { Button } from '@components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@components/ui/card'
import { AppShell } from '@components/layout/AppShell'
import { VendorLogo } from '@components/catalog/VendorLogo'
import {
    EditVendorDialog,
    type EditableVendor,
} from '@components/catalog/EditVendorDialog'
import { cn } from '@lib/utils'

// =============================================================================
// ТИПЫ
// =============================================================================

interface VendorInfo {
    code: string
    name: string
    description?: { en: string; ru: string }
    website?: string
    iconUrl: string | null
}

interface ModelVersion {
    key: string
    version: string
    protocols: string[]
}

interface VendorModel {
    code: string
    vendor: string
    model: string
    type: { en: string; ru: string }
    versions: ModelVersion[]
}

interface VendorResponse {
    vendor: VendorInfo
    models: VendorModel[]
}

// =============================================================================
// СТРАНИЦА
// =============================================================================

export default function VendorPage({
                                       params,
                                   }: {
    params: Promise<{ vendorCode: string }>
}) {
    const { vendorCode } = use(params)
    const code = decodeURIComponent(vendorCode)

    const router = useRouter()
    const { t, locale } = useTranslation()
    const translateError = useErrorMessage()

    const [vendor, setVendor] = useState<VendorInfo | null>(null)
    const [models, setModels] = useState<VendorModel[]>([])
    const [loading, setLoading] = useState(true)
    const [expandedModel, setExpandedModel] = useState<string | null>(null)
    const [editOpen, setEditOpen] = useState(false)

    // ===========================================================================
    // ЗАГРУЗКА
    // ===========================================================================

    async function loadVendor() {
        setLoading(true)
        try {
            const data = await api.get<VendorResponse>(
                `/api/profiles/vendors/${encodeURIComponent(code)}`
            )
            setVendor(data.vendor)
            setModels(data.models)
        } catch (e) {
            toast.error(translateError(e))
            router.push('/catalog')
        } finally {
            setLoading(false)
        }
    }

    useEffect(() => {
        void loadVendor()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [code])

    // ===========================================================================
    // ДЕЙСТВИЯ
    // ===========================================================================

    async function handleDelete(key: string) {
        if (!confirm(t('catalog.delete.confirm', { key }))) return
        try {
            await api.delete(`/api/profiles/${encodeProfileKey(key)}`)
            toast.success(t('catalog.deleted', { key }))
            void loadVendor()
        } catch (e) {
            toast.error(translateError(e))
        }
    }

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
        } catch (e) {
            toast.error(translateError(e))
        }
    }

    // ===========================================================================
    // РЕНДЕР
    // ===========================================================================

    if (loading && !vendor) {
        return (
            <AppShell>
                <div className="flex items-center justify-center h-full text-muted-foreground">
                    {t('app.loading')}
                </div>
            </AppShell>
        )
    }

    if (!vendor) return null

    const editableVendor: EditableVendor = {
        code: vendor.code,
        name: vendor.name,
        description: vendor.description,
        website: vendor.website,
        iconUrl: vendor.iconUrl,
    }

    return (
        <AppShell>
            <div className="container mx-auto py-8">
                {/* Шапка */}
                <div className="mb-6 flex items-start justify-between gap-4">
                    <div className="flex items-start gap-4 min-w-0">
                        <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => router.push('/catalog')}
                            title={t('catalog.backToVendors')}
                        >
                            <ArrowLeft className="h-4 w-4" />
                        </Button>

                        <VendorLogo
                            code={vendor.code}
                            name={vendor.name}
                            iconUrl={vendor.iconUrl}
                            size="md"
                        />

                        <div className="min-w-0">
                            <h1 className="text-2xl font-semibold truncate">{vendor.name}</h1>
                            {vendor.description && (
                                <p className="text-sm text-muted-foreground mt-1">
                                    {vendor.description[locale]}
                                </p>
                            )}
                            {vendor.website && (
                                <a
                                    href={vendor.website}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-xs text-primary hover:underline mt-1 inline-block"
                                >
                                    {vendor.website}
                                </a>
                            )}
                        </div>
                    </div>

                    <div className="flex gap-2 shrink-0">
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setEditOpen(true)}
                            title={t('vendor.editTitle')}
                        >
                            <Pencil className="h-3.5 w-3.5" />
                            {t('common.change')}
                        </Button>

                        <Button variant="outline" size="icon" onClick={() => void loadVendor()}>
                            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                        </Button>
                    </div>
                </div>

                {/* Список моделей */}
                <div className="space-y-4">
                    {models.map((model) => {
                        const expanded = expandedModel === model.code
                        return (
                            <Card key={model.code}>
                                <CardHeader className="pb-3">
                                    <button
                                        type="button"
                                        onClick={() => setExpandedModel(expanded ? null : model.code)}
                                        className="w-full flex items-start gap-2 text-left"
                                    >
                                        <ChevronRight
                                            className={cn(
                                                'h-4 w-4 mt-1 text-muted-foreground transition-transform shrink-0',
                                                expanded && 'rotate-90'
                                            )}
                                        />
                                        <div className="flex-1 min-w-0">
                                            <CardTitle className="text-base">{model.model}</CardTitle>
                                            <p className="text-sm text-muted-foreground">
                                                {model.type[locale]} · {model.code} ·{' '}
                                                {model.versions.length}
                                            </p>
                                        </div>
                                    </button>
                                </CardHeader>

                                {expanded && (
                                    <CardContent className="pt-0">
                                        <div className="space-y-1">
                                            {model.versions.map((v) => (
                                                <div
                                                    key={v.key}
                                                    className="flex items-center justify-between gap-2 py-1.5 px-2 rounded hover:bg-accent/50 group"
                                                >
                                                    <div className="flex items-center gap-3 min-w-0 flex-1">
                            <span className="font-mono text-sm shrink-0">
                              v{v.version}
                            </span>
                                                        <span className="text-muted-foreground text-xs truncate">
                              {v.protocols.join(', ')}
                            </span>
                                                    </div>

                                                    <div className="flex items-center gap-1 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
                                                        <Button
                                                            variant="ghost"
                                                            size="icon"
                                                            className="h-7 w-7"
                                                            onClick={() => void handleExport(v.key)}
                                                            title={t('catalog.export')}
                                                        >
                                                            <Download className="h-3.5 w-3.5" />
                                                        </Button>
                                                        <Button
                                                            variant="ghost"
                                                            size="icon"
                                                            className="h-7 w-7 text-destructive hover:text-destructive"
                                                            onClick={() => void handleDelete(v.key)}
                                                            title={t('common.delete')}
                                                        >
                                                            <Trash2 className="h-3.5 w-3.5" />
                                                        </Button>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </CardContent>
                                )}
                            </Card>
                        )
                    })}
                </div>
            </div>

            <EditVendorDialog
                open={editOpen}
                onOpenChange={setEditOpen}
                vendor={editableVendor}
                onSaved={() => void loadVendor()}
            />
        </AppShell>
    )
}