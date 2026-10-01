'use client'

import { useEffect, useState } from 'react'
import { Cpu } from 'lucide-react'
import { cn } from '@lib/utils'

export type ImageSize = 'sm' | 'md' | 'lg'
type Variant = 'vendor' | 'device'

const SIZE: Record<Variant, Record<ImageSize, string>> = {
    vendor: { sm: 'w-12 h-12', md: 'w-16 h-16', lg: 'w-24 h-24' },
    device: { sm: 'w-16 h-16', md: 'w-24 h-24', lg: 'w-32 h-32' },
}
const TEXT: Record<ImageSize, string> = { sm: 'text-lg', md: 'text-2xl', lg: 'text-4xl' }
const ICON: Record<ImageSize, string> = { sm: 'h-6 w-6', md: 'h-8 w-8', lg: 'h-12 w-12' }

/** Стабильный цвет из строки: одна и та же модель всегда одного цвета. */
function colorFromString(str: string, variant: Variant): { bg: string; fg: string } {
    let hash = 0
    for (let i = 0; i < str.length; i++) hash = str.charCodeAt(i) + ((hash << 5) - hash)
    const hue = Math.abs(hash) % 360
    return variant === 'vendor'
        ? { bg: `hsl(${hue} 45% 30%)`, fg: `hsl(${hue} 70% 85%)` }
        : { bg: `hsl(${hue} 30% 20%)`, fg: `hsl(${hue} 55% 70%)` }
}

interface EntityImageProps {
    seed: string
    name: string
    src: string | null
    variant: Variant
    size?: ImageSize
    className?: string
}

/** Изображение с заглушкой: файла нет или он не загрузился — показывается цветная плашка. */
export function EntityImage({ seed, name, src, variant, size = 'md', className }: EntityImageProps) {
    const [failed, setFailed] = useState(false)
    useEffect(() => setFailed(false), [src])
    const box = cn('flex shrink-0 items-center justify-center overflow-hidden rounded-lg', SIZE[variant][size], className)

    if (src && !failed) {
        return (
            <div className={cn(box, 'bg-muted')}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={src} alt={name} onError={() => setFailed(true)} className="max-h-full max-w-full object-contain p-1" />
            </div>
        )
    }

    const colors = colorFromString(seed, variant)
    if (variant === 'vendor') {
        const letter = name.trim().charAt(0).toUpperCase() || '?'
        return (
            <div className={cn(box, 'font-semibold', TEXT[size])} style={{ backgroundColor: colors.bg, color: colors.fg }}>
                {letter}
            </div>
        )
    }
    return (
        <div className={box} style={{ backgroundColor: colors.bg }}>
            <Cpu className={ICON[size]} style={{ color: colors.fg }} />
        </div>
    )
}