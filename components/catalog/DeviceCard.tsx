'use client'

import { AlertTriangle } from 'lucide-react'
import { PROTOCOL_INFO, type Protocol, type VendorModelInfo } from '@core/models'
import { localize } from '@core/values'
import { useTranslation } from '@/messages'
import { Card, CardContent } from '@components/ui/card'
import { DeviceImage } from './DeviceImage'

export type { VendorModelInfo }

interface DeviceCardProps {
    model: VendorModelInfo
    onOpen: () => void
}

export function DeviceCard({ model, onOpen }: DeviceCardProps) {
    const { t, tp, locale } = useTranslation()
    const latest = model.versions[0]
    const protocols = Array.from(new Set<Protocol>(model.versions.flatMap((v) => v.protocols)))
    const warnings = model.versions.reduce((n, v) => n + v.warningCount, 0)

    return (
        <button type="button" onClick={onOpen} className="w-full text-left">
            <Card className="h-full cursor-pointer transition-colors hover:border-primary/50 hover:bg-accent/50">
                <CardContent className="flex flex-col items-center gap-3 p-6 text-center">
                    <DeviceImage code={model.code} name={model.model} imageUrl={model.imageUrl} size="lg" />
                    <div className="min-w-0 w-full">
                        <h3 className="truncate font-medium">{model.model}</h3>
                        <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{localize(model.type, locale)}</p>
                    </div>
                    <div className="flex flex-wrap justify-center gap-1">
                        {protocols.map((p) => (
                            <span key={p} className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                                {PROTOCOL_INFO[p].label}
                            </span>
                        ))}
                    </div>
                    <div className="text-xs text-muted-foreground">
                        {latest && `v${latest.version} · `}
                        {tp('count.versions', model.versions.length)}
                    </div>
                    {warnings > 0 && (
                        <div className="flex items-center gap-1 text-xs text-status-warning" title={t('catalog.warnings_other', { count: warnings })}>
                            <AlertTriangle className="h-3 w-3" />
                            {tp('catalog.warnings', warnings)}
                        </div>
                    )}
                </CardContent>
            </Card>
        </button>
    )
}