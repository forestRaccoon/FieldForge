'use client'

import { useCallback, useEffect, useState } from 'react'
import { Loader2, Network } from 'lucide-react'
import { toast } from 'sonner'
import { systemApi } from '@lib/api'
import { useErrorToast, useSystemResources } from '@lib/hooks'
import { useTranslation } from '@/messages'
import { Checkbox } from '@components/ui/checkbox'

type State = Awaited<ReturnType<typeof systemApi.settings>>

/**
 * Доступ к приложению из локальной сети. Выключено — сервер слушает только 127.0.0.1,
 * включено — 0.0.0.0. Смена перезапускает сервер; менять можно только на самом компьютере.
 */
export function NetworkAccessCard() {
    const { t } = useTranslation()
    const showError = useErrorToast()
    const [state, setState] = useState<State | null>(null)
    const [restarting, setRestarting] = useState(false)
    const { interfaces } = useSystemResources(state?.running.networkAccess ?? false)

    const load = useCallback(() => systemApi.settings().then(setState), [])
    useEffect(() => {
        load().catch(showError)
    }, [load, showError])

    /** Сервер перезапускается: ждём, пока снова ответит, и перечитываем состояние. */
    async function waitForServer() {
        await new Promise((r) => setTimeout(r, 1500))
        for (let i = 0; i < 60; i++) {
            try {
                await load()
                return true
            } catch {
                await new Promise((r) => setTimeout(r, 1000))
            }
        }
        return false
    }

    async function toggle(networkAccess: boolean) {
        try {
            const { restarting: willRestart } = await systemApi.setNetworkAccess(networkAccess)
            if (!willRestart) {
                await load()
                toast.info(t('settings.network.restartManually'))
                return
            }
            setRestarting(true)
            const back = await waitForServer()
            setRestarting(false)
            if (back) toast.success(networkAccess ? t('settings.network.enabled') : t('settings.network.disabled'))
            else toast.error(t('settings.network.notBack'))
        } catch (e) {
            showError(e)
        }
    }

    if (!state) return null
    const wanted = state.settings.networkAccess
    const pendingRestart = wanted !== state.running.networkAccess
    const port = typeof window !== 'undefined' ? window.location.port : ''
    const addresses = interfaces.filter((i) => !i.isApipa && i.address).map((i) => `http://${i.address}${port ? `:${port}` : ''}`)

    return (
        <div className="rounded-xl border bg-card/60 p-4">
            <label className={state.local && !restarting ? 'flex cursor-pointer items-start gap-3' : 'flex items-start gap-3 opacity-80'}>
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border bg-primary/5 text-foreground/80">
                    {restarting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Network className="h-4 w-4" />}
                </span>
                <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{t('settings.network.title')}</span>
                    <span className="block text-xs text-muted-foreground">
                        {restarting
                            ? t('settings.network.restarting')
                            : wanted
                                ? t('settings.network.onHint')
                                : t('settings.network.offHint')}
                    </span>
                </span>
                <Checkbox
                    className="mt-1"
                    checked={wanted}
                    disabled={!state.local || restarting}
                    onChange={(e) => void toggle(e.target.checked)}
                    aria-label={t('settings.network.title')}
                />
            </label>

            {!state.local && <p className="mt-3 text-xs text-status-warning">{t('settings.network.onlyLocal')}</p>}
            {pendingRestart && !restarting && (
                <p className="mt-3 text-xs text-status-warning">{t('settings.network.restartManually')}</p>
            )}
            {state.running.networkAccess && addresses.length > 0 && (
                <div className="mt-3 rounded-md bg-muted/40 px-3 py-2 text-xs">
                    <div className="mb-1 text-muted-foreground">{t('settings.network.addresses')}</div>
                    {addresses.map((a) => (
                        <div key={a} className="font-mono">
                            {a}
                        </div>
                    ))}
                    <div className="mt-1.5 text-status-warning">{t('settings.network.warning')}</div>
                </div>
            )}
        </div>
    )
}
