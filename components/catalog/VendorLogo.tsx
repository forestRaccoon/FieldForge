'use client'

import { EntityImage, type ImageSize } from './EntityImage'

interface VendorLogoProps {
    code: string
    name: string
    iconUrl: string | null
    size?: ImageSize
    className?: string
}

export function VendorLogo({ code, name, iconUrl, size = 'md', className }: VendorLogoProps) {
    return <EntityImage seed={code} name={name} src={iconUrl} variant="vendor" size={size} className={className} />
}