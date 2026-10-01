'use client'

import { EntityImage, type ImageSize } from './EntityImage'

interface DeviceImageProps {
    code: string
    name: string
    imageUrl: string | null
    size?: ImageSize
    className?: string
}

export function DeviceImage({ code, name, imageUrl, size = 'md', className }: DeviceImageProps) {
    return <EntityImage seed={code} name={name} src={imageUrl} variant="device" size={size} className={className} />
}