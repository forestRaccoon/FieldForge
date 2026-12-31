import { cn } from '@lib/utils'

/** Знак (как app/icon.svg): узел ПК и три линии в цветах протоколов. Тёмная плитка читается в обеих темах. */
export function LogoMark({ size = 28, className }: { size?: number; className?: string }) {
    return (
        <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden className={cn('shrink-0', className)}>
            <rect x="1" y="1" width="30" height="30" rx="8" fill="#141C2E" stroke="#2B3A58" strokeWidth="1.5" />
            <path d="M7 16C12 16 12 8.5 17 8.5H25" stroke="#D9962B" strokeWidth="2.6" strokeLinecap="round" />
            <path d="M7 16H25" stroke="#3FA463" strokeWidth="2.6" strokeLinecap="round" />
            <path d="M7 16C12 16 12 23.5 17 23.5H25" stroke="#14A390" strokeWidth="2.6" strokeLinecap="round" />
            <circle cx="21" cy="8.5" r="2.4" fill="#FDE7C2" />
            <circle cx="17" cy="16" r="2.4" fill="#D1FADF" />
            <circle cx="23" cy="23.5" r="2.4" fill="#C7F7EF" />
            <circle cx="7" cy="16" r="3.2" fill="#E2E8F0" />
        </svg>
    )
}

interface LogoProps {
    /** Высота знака в пикселях; надпись подстраивается. */
    height?: number
    alt?: string
    className?: string
}

/** Знак и надпись «FieldForge» цветом текста темы. */
export function Logo({ height = 28, alt = 'FieldForge', className }: LogoProps) {
    return (
        <span role="img" aria-label={alt} className={cn('inline-flex select-none items-center gap-2', className)}>
            <LogoMark size={height} />
            <span aria-hidden className="font-semibold tracking-tight text-foreground" style={{ fontSize: height * 0.6 }}>
                FieldForge
            </span>
        </span>
    )
}
