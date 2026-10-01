'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import type { CatalogEntry } from '@core/profiles/ProfileRegistry'
import { api } from '@lib/api'

export type { CatalogEntry }

/** Каталог профилей (модели и версии). Загружается, когда active становится true. */
export function useProfileCatalog(active: boolean) {
    const [entries, setEntries] = useState<CatalogEntry[]>([])
    const [loading, setLoading] = useState(false)

    useEffect(() => {
        if (!active) return
        let alive = true
        setLoading(true)
        api.get<{ entries: CatalogEntry[] }>('/api/profiles')
            .then((data) => {
                if (alive) setEntries(data.entries)
            })
            .catch(() => {
                if (alive) setEntries([])
            })
            .finally(() => {
                if (alive) setLoading(false)
            })
        return () => {
            alive = false
        }
    }, [active])

    const labels = useMemo(() => {
        const map = new Map<string, string>()
        for (const e of entries) for (const v of e.versions) map.set(v.key, `${e.vendor} ${e.model} · v${v.version}`)
        return map
    }, [entries])

    /** «ACME VFD-700 · v1.0.0» по ключу профиля; неизвестный ключ — как есть. */
    const labelOf = useCallback((key: string) => labels.get(key) ?? key, [labels])

    return { entries, loading, labelOf }
}