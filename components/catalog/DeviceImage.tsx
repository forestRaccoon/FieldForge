'use client'

import { Cpu } from 'lucide-react'
import { cn } from '@lib/utils'

interface DeviceImageProps {
    code: string
    name: string
    imageUrl: string | null
    size?: 'sm' | 'md' | 'lg'
    className?: string
}

const SIZE_CLASSES = {
    sm: 'w-16 h-16',
    md: 'w-24 h-24',
    lg: 'w-32 h-32',
}

const ICON_SIZE = {
    sm: 'h-6 w-6',
    md: 'h-8 w-8',
    lg: 'h-12 w-12',
}

function colorFromString(str: string): { bg: string; fg: string } {
    let hash = 0
    for (let i = 0; i < str.length; i++) {
        hash = str.charCodeAt(i) + ((hash << 5) - hash)
    }
    const hue = Math.abs(hash) % 360
    return {
        bg: `hsl(${hue} 30% 20%)`,
        fg: `hsl(${hue} 55% 70%)`,
    }
}

export function DeviceImage({
                                code,
                                name,
                                imageUrl,
                                size = 'md',
                                className,
                            }: DeviceImageProps) {
    const sizeClass = SIZE_CLASSES[size]

    if (imageUrl) {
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
                    src={imageUrl}
                    alt={name}
                    className="max-w-full max-h-full object-contain p-1"
                />
            </div>
        )
    }

    const colors = colorFromString(code)

    return (
        <div
            className={cn(
                'rounded-lg flex items-center justify-center shrink-0',
                sizeClass,
                className
            )}
            style={{ backgroundColor: colors.bg }}
        >
            <Cpu className={ICON_SIZE[size]} style={{ color: colors.fg }} />
        </div>
    )
}