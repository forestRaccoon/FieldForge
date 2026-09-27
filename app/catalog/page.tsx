'use client'

import { useEffect, useState } from 'react'
import { RefreshCw, Upload, AlertCircle } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@lib/api'
import { useTranslation } from '@/messages'
import { useErrorMessage } from '@lib/hooks'
import { Button } from '@components/ui/button'
import { Card, CardContent } from '@components/ui/card'
import { AppShell } from '@components/layout/AppShell'
import { ImportProfileDialog } from '@components/catalog/ImportProfileDialog'
import { VendorCard, type VendorSummary } from '@components/catalog/VendorCard'

// =============================================================================
// ТИПЫ
// =============================================================================

interface CatalogError {
    filePath: string
    message: string
    details?: Array<{ path: string; message: string }>
}

interface VendorsResponse {
    vendors: VendorSummary[]
    errors: CatalogError[]
}

// =============================================================================
// СТРАНИЦА
// =============================================================================

export default function CatalogPage() {
    const { t } = useTranslation()
    const translateError = useErrorMessage()

    const [vendors, setVendors] = useState<VendorSummary[]>([])
    const [loadErrors, setLoadErrors] = useState<CatalogError[]>([])
    const [loading, setLoading] = useState(true)
    const [importOpen, setImportOpen] = useState(false)

    // ===========================================================================
    // ЗАГРУЗКА
    // ===========================================================================

    async function loadCatalog() {
        setLoading(true)
        try {
            const data = await api.get<VendorsResponse>('/api/profiles/vendors')
            setVendors(data.vendors)
            setLoadErrors(data.errors)
        } catch (e) {
            toast.error(translateError(e))
        } finally {
            setLoading(false)
        }
    }

    useEffect(() => {
        void loadCatalog()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    // ===========================================================================
    // РЕНДЕР
    // ===========================================================================

    const isEmpty = vendors.length === 0

    return (
        <AppShell>
            <div className="container mx-auto py-8">
                <div className="mb-6 flex items-center justify-between">
                    <h1 className="text-2xl font-semibold">{t('catalog.title')}</h1>

                    <div className="flex gap-2">
                        <Button
                            variant="outline"
                            size="icon"
                            onClick={() => void loadCatalog()}
                            disabled={loading}
                            title={t('common.refresh')}
                        >
                            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                        </Button>

                        <Button onClick={() => setImportOpen(true)}>
                            <Upload className="h-4 w-4" />
                            {t('catalog.import')}
                        </Button>
                    </div>
                </div>

                {/* Ошибки загрузки профилей */}
                {loadErrors.length > 0 && (
                    <div className="mb-4 space-y-2">
                        {loadErrors.map((err, i) => (
                            <div
                                key={i}
                                className="flex items-start gap-3 p-3 bg-destructive/10 border border-destructive/30 rounded-md"
                            >
                                <AlertCircle className="h-4 w-4 text-destructive shrink-0 mt-0.5" />
                                <div className="text-sm min-w-0 flex-1">
                                    <div className="font-medium mb-1">{t('catalog.loadError')}</div>
                                    <div className="font-mono text-xs text-muted-foreground break-all mb-1">
                                        {err.filePath}
                                    </div>
                                    <div className="text-xs">{err.message}</div>
                                    {err.details && err.details.length > 0 && (
                                        <ul className="text-xs mt-2 space-y-0.5">
                                            {err.details.slice(0, 5).map((d, j) => (
                                                <li key={j} className="font-mono">
                                                    {d.path || '(root)'}: {d.message}
                                                </li>
                                            ))}
                                            {err.details.length > 5 && (
                                                <li className="text-muted-foreground">
                                                    +{err.details.length - 5}
                                                </li>
                                            )}
                                        </ul>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                )}

                {/* Содержимое */}
                {loading && isEmpty ? (
                    <div className="text-center py-16 text-muted-foreground">
                        {t('app.loading')}
                    </div>
                ) : isEmpty ? (
                    <Card>
                        <CardContent className="py-16 text-center">
                            <p className="text-muted-foreground">{t('catalog.empty')}</p>
                        </CardContent>
                    </Card>
                ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                        {vendors.map((vendor) => (
                            <VendorCard
                                key={vendor.code}
                                vendor={vendor}
                                onDeleted={() => void loadCatalog()}
                            />
                        ))}
                    </div>
                )}
            </div>

            <ImportProfileDialog
                open={importOpen}
                onOpenChange={setImportOpen}
                onImported={() => void loadCatalog()}
            />
        </AppShell>
    )
}