'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertCircle, ChevronRight, Library, Loader2, RefreshCw, Upload } from 'lucide-react'
import type { VendorSummary } from '@core/models'
import { catalogApi, type ProfileLoadError } from '@lib/api'
import { useErrorToast } from '@lib/hooks'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { Card, CardContent } from '@components/ui/card'
import { SearchInput } from '@components/ui/search-input'
import { ImportProfileDialog } from '@components/catalog/ImportProfileDialog'
import { BundledProfilesPanel } from '@components/catalog/BundledProfilesPanel'
import { VendorCard } from '@components/catalog/VendorCard'

const SHOWN_ISSUES = 3

export default function CatalogPage() {
    const { t, tp } = useTranslation()
    const showError = useErrorToast()
    const [vendors, setVendors] = useState<VendorSummary[]>([])
    const [errors, setErrors] = useState<ProfileLoadError[]>([])
    const [loading, setLoading] = useState(true)
    const [importOpen, setImportOpen] = useState(false)
    const [query, setQuery] = useState('')
    const [showErrors, setShowErrors] = useState(false)

    const load = useCallback(async () => {
        setLoading(true)
        try {
            const data = await catalogApi.vendors()
            setVendors(data.vendors)
            setErrors(data.errors)
        } catch (e) {
            showError(e)
        } finally {
            setLoading(false)
        }
    }, [showError])

    useEffect(() => {
        void load()
    }, [load])

    const filtered = useMemo(() => {
        const q = query.trim().toLowerCase()
        return q ? vendors.filter((v) => v.name.toLowerCase().includes(q) || v.code.includes(q)) : vendors
    }, [vendors, query])

    return (
        <div className="container mx-auto max-w-6xl py-8">
            <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-semibold">{t('catalog.title')}</h1>
                    <p className="text-sm text-muted-foreground">{t('catalog.subtitle')}</p>
                </div>
                <div className="flex gap-2">
                    <Button variant="outline" size="icon" onClick={() => void load()} disabled={loading} title={t('common.refresh')}>
                        <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} />
                    </Button>
                    <Button onClick={() => setImportOpen(true)}>
                        <Upload className="h-4 w-4" />
                        {t('catalog.import')}
                    </Button>
                </div>
            </div>

            <BundledProfilesPanel onChanged={() => void load()} />

            {errors.length > 0 && (
                <div className="mb-4 rounded-md border border-destructive/40 bg-destructive/10 text-sm">
                    <button
                        type="button"
                        onClick={() => setShowErrors((s) => !s)}
                        className="flex w-full items-center gap-2 px-3 py-2 text-left"
                    >
                        <AlertCircle className="h-4 w-4 shrink-0 text-destructive" />
                        <span className="flex-1 font-medium">{tp('catalog.loadErrors', errors.length)}</span>
                        <span className="flex items-center gap-1 text-xs text-muted-foreground">
                            {showErrors ? t('catalog.loadErrors.hide') : t('catalog.loadErrors.show')}
                            <ChevronRight className={cn('h-3.5 w-3.5 transition-transform', showErrors && 'rotate-90')} />
                        </span>
                    </button>
                    {showErrors && (
                        <div className="space-y-3 border-t border-destructive/30 px-3 py-3">
                            {errors.map((err, i) => (
                                <div key={`${err.filePath}-${i}`} className="text-xs">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="rounded bg-destructive/20 px-1.5 py-0.5 font-medium">
                                            {t(`catalog.reason.${err.reason}`)}
                                        </span>
                                        <span className="break-all font-mono text-muted-foreground">{err.filePath}</span>
                                    </div>
                                    <div className="mt-1">{err.message}</div>
                                    {err.issues.length > 0 && (
                                        <ul className="mt-1 space-y-0.5 font-mono">
                                            {err.issues.slice(0, SHOWN_ISSUES).map((issue, j) => (
                                                <li key={j}>
                                                    <span className="text-muted-foreground">{issue.path || '(root)'}:</span> {issue.message}
                                                </li>
                                            ))}
                                            {err.issues.length > SHOWN_ISSUES && (
                                                <li className="text-muted-foreground">
                                                    {t('catalog.moreIssues', { count: err.issues.length - SHOWN_ISSUES })}
                                                </li>
                                            )}
                                        </ul>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}

            {vendors.length > 0 && (
                <SearchInput
                    value={query}
                    onChange={setQuery}
                    placeholder={t('catalog.search')}
                    counter={t('catalog.found', { shown: filtered.length, total: vendors.length })}
                    className="mb-4 max-w-sm"
                />
            )}

            {loading && vendors.length === 0 ? (
                <div className="flex items-center justify-center gap-2 py-16 text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {t('app.loading')}
                </div>
            ) : vendors.length === 0 ? (
                <Card>
                    <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
                        <Library className="h-10 w-10 text-muted-foreground/50" />
                        <div className="font-medium">{t('catalog.empty.title')}</div>
                        <p className="max-w-md text-sm text-muted-foreground">{t('catalog.empty.text')}</p>
                        <Button className="mt-2" onClick={() => setImportOpen(true)}>
                            <Upload className="h-4 w-4" />
                            {t('catalog.import')}
                        </Button>
                    </CardContent>
                </Card>
            ) : filtered.length === 0 ? (
                <div className="py-16 text-center text-sm text-muted-foreground">{t('catalog.noMatches')}</div>
            ) : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {filtered.map((vendor) => (
                        <VendorCard key={vendor.code} vendor={vendor} onDeleted={() => void load()} />
                    ))}
                </div>
            )}

            <ImportProfileDialog open={importOpen} onOpenChange={setImportOpen} onImported={() => void load()} />
        </div>
    )
}