'use client'

import { Card, CardContent } from '@components/ui/card'
import { useTranslation } from '@/messages'
import { DeviceImage } from './DeviceImage'

// =============================================================================
// ТИПЫ
// =============================================================================

export interface ModelVersion {
    key: string
    version: string
    protocols: string[]
}

export interface VendorModelSummary {
    code: string
    vendor: string
    model: string
    type: { en: string; ru: string }
    imageUrl: string | null
    versions: ModelVersion[]
}

interface DeviceCardProps {
    model: VendorModelSummary
    onOpen: () => void
}

// =============================================================================
// КОМПОНЕНТ
// =============================================================================

export function DeviceCard({ model, onOpen }: DeviceCardProps) {
    const { t, locale } = useTranslation()

    return (
        <button
            type="button"
            onClick={onOpen}
            className="text-left w-full"
        >
            <Card className="h-full hover:bg-accent/50 hover:border-primary/50 transition-colors cursor-pointer">
                <CardContent className="p-6 flex flex-col items-center text-center gap-4">
                    <DeviceImage
                        code={model.code}
                        name={model.model}
                        imageUrl={model.imageUrl}
                        size="lg"
                    />

                    <div className="min-w-0 w-full">
                        <h3 className="font-medium truncate">{model.model}</h3>
                        <p className="text-xs text-muted-foreground mt-1 line-clamp-2">
                            {model.type[locale]}
                        </p>
                    </div>

                    <div className="text-xs text-muted-foreground">
                        {model.versions.length} {t('catalog.versionsCount')}
                    </div>
                </CardContent>
            </Card>
        </button>
    )
}