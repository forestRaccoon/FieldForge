'use client'

import { Boxes } from 'lucide-react'
import { cn } from '@lib/utils'

interface VendorLogoProps {
    code: string
    name: string
    iconUrl: string | null
    size?: 'sm' | 'md' | 'lg'
    className?: string
}

const SIZE_CLASSES = {
    sm: 'w-12 h-12',
    md: 'w-16 h-16',
    lg: 'w-24 h-24',
}

const TEXT_CLASSES = {
    sm: 'text-lg',
    md: 'text-2xl',
    lg: 'text-4xl',
}

const ICON_SIZE = {
    sm: 'h-6 w-6',
    md: 'h-8 w-8',
    lg: 'h-12 w-12',
}

/**
 * Генерирует стабильный цвет (HSL) из строки.
 */
function colorFromString(str: string): { bg: string; fg: string } {
    let hash = 0
    for (let i = 0; i < str.length; i++) {
        hash = str.charCodeAt(i) + ((hash << 5) - hash)
    }
    const hue = Math.abs(hash) % 360
    return {
        bg: `hsl(${hue} 45% 30%)`,
        fg: `hsl(${hue} 70% 85%)`,
    }
}

export function VendorLogo({
                               code,
                               name,
                               iconUrl,
                               size = 'md',
                               className,
                           }: VendorLogoProps) {
    const sizeClass = SIZE_CLASSES[size]

    if (iconUrl) {
        return (
            <div
                className={cn(
                    'rounded-lg bg-muted flex items-center justify-center overflow-hidden shrink-0',
                    sizeClass,
                    className
                )}
            >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                    src={iconUrl}
                    alt={name}
                    className="max-w-full max-h-full object-contain p-1"
                />
            </div>
        )
    }

    // Fallback: первая буква на цветном фоне
    const letter = name.trim().charAt(0).toUpperCase() || '?'

    if (!letter || letter === '?') {
        return (
            <div
                className={cn(
                    'rounded-lg bg-muted flex items-center justify-center shrink-0',
                    sizeClass,
                    className
                )}
            >
                <Boxes className={cn('text-muted-foreground', ICON_SIZE[size])} />
            </div>
        )
    }

    const colors = colorFromString(code)

    return (
        <div
            className={cn(
                'rounded-lg flex items-center justify-center shrink-0 font-semibold',
                sizeClass,
                TEXT_CLASSES[size],
                className
            )}
            style={{ backgroundColor: colors.bg, color: colors.fg }}
        >
            {letter}
        </div>
    )
}