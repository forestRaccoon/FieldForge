'use client'

import { useCallback, useEffect, useState } from 'react'
import { Loader2, PackageCheck } from 'lucide-react'
import { toast } from 'sonner'
import { catalogApi, type BundledProfile } from '@lib/api'
import { confirmAction } from '@lib/stores'
import { useErrorToast } from '@lib/hooks'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'

/**
 * Профили из комплекта приложения, которых нет в каталоге или которые в каталоге другие:
 * установить и обновить одной кнопкой. Когда всё совпадает — панели нет.
 */
export function BundledProfilesPanel({ onChanged }: { onChanged: () => void }) {
    const { t } = useTranslation()
    const showError = useErrorToast()
    const [items, setItems] = useState<BundledProfile[]>([])
    const [busy, setBusy] = useState(false)

    const load = useCallback(async () => {
        try {
            const { profiles } = await catalogApi.bundled()
            setItems(profiles.filter((p) => p.status !== 'same'))
        } catch (e) {
            showError(e)
        }
    }, [showError])

    useEffect(() => {
        void load()
    }, [load])

    if (items.length === 0) return null

    async function install() {
        const changed = items.filter((p) => p.status === 'different')
        if (changed.length > 0) {
            const ok = await confirmAction({
                title: t('catalog.bundled.confirmTitle'),
                description: t('catalog.bundled.confirmText', { list: changed.map((p) => p.model).join(', ') }),
                confirmText: t('catalog.bundled.confirm'),
            })
            if (!ok) return
        }
        setBusy(true)
        try {
            const { written } = await catalogApi.installBundled(items.map((p) => p.key))
            const names = items.filter((p) => written.includes(p.key)).map((p) => p.model)
            if (names.length > 0) toast.success(t('catalog.bundled.done', { list: names.join(', ') }))
            onChanged()
            await load()
        } catch (e) {
            showError(e)
        } finally {
            setBusy(false)
        }
    }

    return (
        <section className="mb-6 flex flex-wrap items-start gap-4 rounded-lg border border-primary/30 bg-primary/5 p-4">
            <PackageCheck className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
            <div className="min-w-0 flex-1 space-y-2">
                <div>
                    <h2 className="text-sm font-semibold">{t('catalog.bundled.title')}</h2>
                    <p className="text-xs text-muted-foreground">{t('catalog.bundled.text')}</p>
                </div>
                <ul className="flex flex-wrap gap-1.5">
                    {items.map((p) => (
                        <li key={p.key} className="flex items-center gap-1.5 rounded-md border bg-card px-2 py-1 text-xs" title={p.key}>
                            <span className="font-medium">{p.model}</span>
                            <span className="text-muted-foreground">{p.vendor}</span>
                            <span
                                className={
                                    p.status === 'none'
                                        ? 'rounded bg-primary/15 px-1 text-2xs font-medium text-primary'
                                        : 'rounded bg-status-warning/15 px-1 text-2xs font-medium text-status-warning'
                                }
                            >
                                {t(p.status === 'none' ? 'catalog.bundled.new' : 'catalog.bundled.update')}
                            </span>
                        </li>
                    ))}
                </ul>
            </div>
            <Button onClick={() => void install()} disabled={busy} className="shrink-0">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <PackageCheck className="h-4 w-4" />}
                {t('catalog.bundled.installAll', { count: items.length })}
            </Button>
        </section>
    )
}
