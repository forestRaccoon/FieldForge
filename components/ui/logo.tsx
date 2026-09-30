import { cn } from '@lib/utils'

interface LogoProps {
    /** Высота логотипа в пикселях. Ширина подстроится автоматически. */
    height?: number
    alt?: string
    className?: string
}

export function Logo({ height = 28, alt = 'FieldForge', className }: LogoProps) {
    return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
            src="/logo.svg"
            alt={alt}
            style={{ height }}
            className={cn('w-auto select-none', className)}
            draggable={false}
        />
    )
}