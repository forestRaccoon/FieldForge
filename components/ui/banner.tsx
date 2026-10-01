import type { LucideIcon } from 'lucide-react'
import { cn } from '@lib/utils'

type Tone = 'info' | 'warning' | 'error'

const TONES: Record<Tone, string> = {
    info: 'bg-primary/10 border-primary/30',
    warning: 'bg-status-warning/10 border-status-warning/40',
    error: 'bg-destructive/10 border-destructive/40',
}

const ICON_TONES: Record<Tone, string> = {
    info: 'text-primary',
    warning: 'text-status-warning',
    error: 'text-destructive',
}

interface BannerProps {
    tone?: Tone
    icon: LucideIcon
    /** Вращающийся значок (идёт процесс). */
    spin?: boolean
    title?: string
    children?: React.ReactNode
    actions?: React.ReactNode
}

/** Полоса уведомления под шапкой страницы. */
export function Banner({ tone = 'info', icon: Icon, spin, title, children, actions }: BannerProps) {
    return (
        <div role="status" className={cn('flex items-start gap-3 border-b px-4 py-2.5 text-sm', TONES[tone])}>
            <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', ICON_TONES[tone], spin && 'animate-spin')} />
            <div className="min-w-0 flex-1">
                {title && <div className="font-medium">{title}</div>}
                {children && <div className="text-muted-foreground">{children}</div>}
            </div>
            {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </div>
    )
}