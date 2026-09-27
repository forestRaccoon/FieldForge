'use client'

import Link from 'next/link'
import { Boxes } from 'lucide-react'
import { Card, CardContent } from '@components/ui/card'
import { useTranslation } from '@/messages'

export interface VendorSummary {
    code: string
    name: string
    description?: { en: string; ru: string }
    website?: string
    iconUrl: string | null
    modelsCount: number
    versionsCount: number
}

export function VendorCard({ vendor }: { vendor: VendorSummary }) {
    const { t, locale } = useTranslation()

    return (
        <Link href={`/catalog/${encodeURIComponent(vendor.code)}`}>
            <Card className="h-full hover:bg-accent/50 hover:border-primary/50 transition-colors cursor-pointer">
                <CardContent className="p-6 flex flex-col items-center text-center gap-4">
                    <div className="w-24 h-24 rounded-lg bg-muted flex items-center justify-center overflow-hidden shrink-0">
                        {vendor.iconUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                                src={vendor.iconUrl}
                                alt={vendor.name}
                                className="max-w-full max-h-full object-contain p-2"
                            />
                        ) : (
                            <Boxes className="h-12 w-12 text-muted-foreground" />
                        )}
                    </div>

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
    )
}