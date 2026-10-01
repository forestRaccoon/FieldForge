'use client'

import { useCallback, useEffect, useState } from 'react'
import type { ComPortInfo, NetworkInterfaceInfo } from '@core/models'
import { systemApi, type ProtocolAvailability } from '@lib/api/system'

/** Список протоколов не меняется во время работы — загружаем один раз. */
let cachedProtocols: ProtocolAvailability[] | null = null

export interface SystemResources {
    ports: ComPortInfo[]
    interfaces: NetworkInterfaceInfo[]
    protocols: ProtocolAvailability[]
    loading: boolean
    refresh: () => Promise<void>
}

/** COM-порты, сетевые интерфейсы и доступные протоколы. Загружаются, когда active становится true. */
export function useSystemResources(active: boolean): SystemResources {
    const [ports, setPorts] = useState<ComPortInfo[]>([])
    const [interfaces, setInterfaces] = useState<NetworkInterfaceInfo[]>([])
    const [protocols, setProtocols] = useState<ProtocolAvailability[]>(cachedProtocols ?? [])
    const [loading, setLoading] = useState(false)

    const refresh = useCallback(async () => {
        setLoading(true)
        const [p, i, pr] = await Promise.allSettled([
            systemApi.ports(),
            systemApi.interfaces(),
            cachedProtocols ? Promise.resolve({ protocols: cachedProtocols }) : systemApi.protocols(),
        ])
        if (p.status === 'fulfilled') setPorts(p.value)
        if (i.status === 'fulfilled') setInterfaces(i.value)
        if (pr.status === 'fulfilled') {
            cachedProtocols = pr.value.protocols
            setProtocols(pr.value.protocols)
        }
        setLoading(false)
    }, [])

    useEffect(() => {
        if (active) void refresh()
    }, [active, refresh])

    return { ports, interfaces, protocols, loading, refresh }
}