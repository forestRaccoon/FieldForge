'use client'

import Link from 'next/link'
import { Card, CardContent } from '@components/ui/card'
import { useTranslation } from '@/messages'
import { VendorLogo } from './VendorLogo'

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
    )
}