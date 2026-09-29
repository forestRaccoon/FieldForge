'use client'

import { use, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Pencil, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@lib/api'
import { useTranslation } from '@/messages'
import { useErrorMessage } from '@lib/hooks'
import { Button } from '@components/ui/button'
import { AppShell } from '@components/layout/AppShell'
import { VendorLogo } from '@components/catalog/VendorLogo'
import {
    DeviceCard,
    type VendorModelSummary,
} from '@components/catalog/DeviceCard'
import { DeviceDetailsDialog } from '@components/catalog/DeviceDetailsDialog'
import {
    EditVendorDialog,
    type EditableVendor,
} from '@components/catalog/EditVendorDialog'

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

interface VendorResponse {
    vendor: VendorInfo
    models: VendorModelSummary[]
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
    const [models, setModels] = useState<VendorModelSummary[]>([])
    const [loading, setLoading] = useState(true)
    const [editOpen, setEditOpen] = useState(false)
    const [openedModelCode, setOpenedModelCode] = useState<string | null>(null)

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

    const openedModel =
        models.find((m) => m.code === openedModelCode) ?? null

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
                            <h1 className="text-2xl font-semibold truncate">
                                {vendor.name}
                            </h1>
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

                        <Button
                            variant="outline"
                            size="icon"
                            onClick={() => void loadVendor()}
                        >
                            <RefreshCw
                                className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`}
                            />
                        </Button>
                    </div>
                </div>

                {/* Плитка моделей */}
                {models.length === 0 ? (
                    <div className="text-center py-16 text-muted-foreground">
                        {t('catalog.empty')}
                    </div>
                ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                        {models.map((model) => (
                            <DeviceCard
                                key={model.code}
                                model={model}
                                onOpen={() => setOpenedModelCode(model.code)}
                            />
                        ))}
                    </div>
                )}
            </div>

            <DeviceDetailsDialog
                open={openedModelCode !== null}
                onOpenChange={(open) => {
                    if (!open) setOpenedModelCode(null)
                }}
                model={openedModel}
                onChanged={() => void loadVendor()}
            />

            <EditVendorDialog
                open={editOpen}
                onOpenChange={setEditOpen}
                vendor={editableVendor}
                onSaved={() => void loadVendor()}
            />
        </AppShell>
    )
}