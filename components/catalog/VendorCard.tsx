'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Trash2, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@lib/api'
import { useTranslation } from '@/messages'
import { useErrorMessage } from '@lib/hooks'
import { Card, CardContent } from '@components/ui/card'
import { Button } from '@components/ui/button'
import { VendorLogo } from './VendorLogo'

// =============================================================================
// ТИПЫ
// =============================================================================

export interface VendorSummary {
    code: string
    name: string
    description?: { en: string; ru: string }
    website?: string
    iconUrl: string | null
    modelsCount: number
    versionsCount: number
}

interface VendorCardProps {
    vendor: VendorSummary
    onDeleted: () => void
}

// =============================================================================
// КОМПОНЕНТ
// =============================================================================

export function VendorCard({ vendor, onDeleted }: VendorCardProps) {
    const { t, locale } = useTranslation()
    const translateError = useErrorMessage()

    const [deleting, setDeleting] = useState(false)

    // ===========================================================================
    // УДАЛЕНИЕ
    // ===========================================================================

    async function handleDelete(e: React.MouseEvent) {
        e.preventDefault()
        e.stopPropagation()

        const confirmed = window.confirm(
            t('vendor.deleteConfirm', {
                name: vendor.name,
                count: vendor.versionsCount,
            })
        )
        if (!confirmed) return

        setDeleting(true)
        try {
            await api.delete(
                `/api/profiles/vendors/${encodeURIComponent(vendor.code)}`
            )
            toast.success(
                t('vendor.deleted', {
                    name: vendor.name,
                    count: vendor.versionsCount,
                })
            )
            onDeleted()
        } catch (err) {
            toast.error(translateError(err))
        } finally {
            setDeleting(false)
        }
    }

    // ===========================================================================
    // РЕНДЕР
    // ===========================================================================

    return (
        <div className="relative group">
            <Link href={`/catalog/${encodeURIComponent(vendor.code)}`}>
                <Card className="h-full hover:bg-accent/50 hover:border-primary/50 transition-colors cursor-pointer">
                    <CardContent className="p-6 flex flex-col items-center text-center gap-4">
                        <VendorLogo
                            code={vendor.code}
                            name={vendor.name}
                            iconUrl={vendor.iconUrl}
                            size="lg"
                        />

                        <div className="min-w-0">
                            <h3 className="font-medium truncate">{vendor.name}</h3>
                            {vendor.description && (
                                <p className="text-xs text-muted-foreground mt-1 line-clamp-2">
                                    {vendor.description[locale]}
                                </p>
                            )}
                        </div>

                        <div className="text-xs text-muted-foreground">
                            {vendor.modelsCount} {t('catalog.modelsCount')} ·{' '}
                            {vendor.versionsCount} {t('catalog.versionsCount')}
                        </div>
                    </CardContent>
                </Card>
            </Link>

            {/* Кнопка удаления — вне Link, позиционирована абсолютно */}
            <Button
                variant="ghost"
                size="icon"
                className="absolute top-2 right-2 h-8 w-8 opacity-0 group-hover:opacity-100 transition-opacity text-destructive hover:text-destructive hover:bg-destructive/10"
                onClick={handleDelete}
                disabled={deleting}
                title={t('vendor.delete')}
            >
                {deleting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                    <Trash2 className="h-4 w-4" />
                )}
            </Button>
        </div>
    )
}