'use client'

import { useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, Loader2, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import type { VendorSummary } from '@core/models'
import { localize } from '@core/values'
import { catalogApi } from '@lib/api'
import { confirmAction } from '@lib/stores'
import { useErrorToast } from '@lib/hooks'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { Card, CardContent } from '@components/ui/card'
import { VendorLogo } from './VendorLogo'

export type { VendorSummary }

interface VendorCardProps {
    vendor: VendorSummary
    onDeleted: () => void
}

export function VendorCard({ vendor, onDeleted }: VendorCardProps) {
    const { t, tp, locale } = useTranslation()
    const showError = useErrorToast()
    const [deleting, setDeleting] = useState(false)

    async function handleDelete(e: React.MouseEvent) {
        e.preventDefault()
        e.stopPropagation()
        const ok = await confirmAction({
            title: t('vendor.delete'),
            description: t('vendor.deleteConfirm', { name: vendor.name, count: tp('count.profiles', vendor.versionsCount) }),
            confirmText: t('common.delete'),
            destructive: true,
        })
        if (!ok) return
        setDeleting(true)
        try {
            await catalogApi.deleteVendor(vendor.code)
            toast.success(t('vendor.deleted', { name: vendor.name }))
            onDeleted()
        } catch (err) {
            showError(err)
        } finally {
            setDeleting(false)
        }
    }

    return (
        <div className="group relative">
            <Link href={`/catalog/${encodeURIComponent(vendor.code)}`}>
                <Card className="h-full cursor-pointer transition-colors hover:border-primary/50 hover:bg-accent/50">
                    <CardContent className="flex flex-col items-center gap-3 p-6 text-center">
                        <VendorLogo code={vendor.code} name={vendor.name} iconUrl={vendor.iconUrl} size="lg" />
                        <div className="min-w-0 w-full">
                            <h3 className="truncate font-medium">{vendor.name}</h3>
                            {vendor.description && (
                                <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                                    {localize(vendor.description, locale)}
                                </p>
                            )}
                        </div>
                        <div className="text-xs text-muted-foreground">
                            {tp('count.models', vendor.modelsCount)} · {tp('count.versions', vendor.versionsCount)}
                        </div>
                        {(vendor.warningCount > 0 || vendor.metaProblem) && (
                            <div className="flex items-center gap-1 text-xs text-status-warning">
                                <AlertTriangle className="h-3 w-3" />
                                {vendor.metaProblem ? '_vendor.json' : tp('catalog.warnings', vendor.warningCount)}
                            </div>
                        )}
                    </CardContent>
                </Card>
            </Link>

            <Button
                variant="ghost"
                size="icon"
                className="absolute right-2 top-2 h-8 w-8 text-destructive opacity-0 transition-opacity hover:bg-destructive/10 hover:text-destructive focus:opacity-100 group-hover:opacity-100"
                onClick={(e) => void handleDelete(e)}
                disabled={deleting}
                title={t('vendor.delete')}
            >
                {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
            </Button>
        </div>
    )
}