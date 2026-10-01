'use client'

import { Cable, Network, Usb } from 'lucide-react'
import { PROTOCOLS, PROTOCOL_INFO, type EnvironmentKind, type LinkType } from '@core/models'
import type { ProtocolAvailability } from '@lib/api'
import { cn } from '@lib/utils'
import { useTranslation, type TranslationKey } from '@/messages'

const LINK_LABEL: Record<LinkType, TranslationKey> = {
    serial: 'link.serial',
    ip: 'link.ip',
    can: 'link.can',
}

const LINK_ICON: Record<LinkType, React.ComponentType<{ className?: string }>> = {
    serial: Cable,
    ip: Network,
    can: Usb,
}

interface ProtocolPickerProps {
    value: EnvironmentKind
    protocols: ProtocolAvailability[]
    onChange: (kind: EnvironmentKind) => void
}

/** Карточки протоколов; ещё не реализованные — серые с пометкой «скоро». */
export function ProtocolPicker({ value, protocols, onChange }: ProtocolPickerProps) {
    const { t } = useTranslation()
    const availability = new Map(protocols.map((p) => [p.kind, p.available]))

    return (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {PROTOCOLS.map((kind) => {
                const info = PROTOCOL_INFO[kind]
                // Пока список не загружен — считаем доступным, сервер всё равно проверит
                const available = availability.get(kind) ?? true
                const selected = kind === value
                const Icon = LINK_ICON[info.link]
                return (
                    <button
                        key={kind}
                        type="button"
                        disabled={!available}
                        onClick={() => onChange(kind)}
                        className={cn(
                            'flex flex-col items-start gap-1 rounded-md border px-3 py-2 text-left transition-colors',
                            selected ? 'border-primary bg-primary/10' : 'hover:bg-accent/50',
                            !available && 'cursor-not-allowed opacity-50 hover:bg-transparent'
                        )}
                    >
                        <span className="text-sm font-medium">{info.label}</span>
                        <span className="flex items-center gap-1 text-xs text-muted-foreground">
                            <Icon className="h-3 w-3" />
                            {t(LINK_LABEL[info.link])}
                            {!available && <span className="ml-1 rounded bg-muted px-1">{t('setup.protocol.soon')}</span>}
                        </span>
                    </button>
                )
            })}
        </div>
    )
}