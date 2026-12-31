'use client'

import { useCallback, useEffect, useState } from 'react'
import { KeyRound, Loader2, Network } from 'lucide-react'
import { toast } from 'sonner'
import { passwordProblem } from '@core/models'
import { systemApi } from '@lib/api'
import { useErrorToast, useSystemResources } from '@lib/hooks'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { Checkbox } from '@components/ui/checkbox'
import { Input } from '@components/ui/input'

type State = Awaited<ReturnType<typeof systemApi.settings>>

/**
 * Доступ к приложению из локальной сети. Выключено — сервер слушает только 127.0.0.1,
 * включено — 0.0.0.0, клиенты из сети входят по паролю. Смена перезапускает сервер; менять доступ и пароль
 * можно только на самом компьютере.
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

    if (!state) {
        return (
            <div className="flex items-center gap-2 rounded-lg border bg-card p-4 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                {t('common.loading')}
            </div>
        )
    }
    const wanted = state.settings.networkAccess
    const canEnable = wanted || state.hasPassword
    const pendingRestart = wanted !== state.running.networkAccess
    const port = typeof window !== 'undefined' ? window.location.port : ''
    const addresses = interfaces.filter((i) => !i.isApipa && i.address).map((i) => `http://${i.address}${port ? `:${port}` : ''}`)

    return (
        <div className="rounded-xl border bg-card/60 p-4">
            <label className={state.local && !restarting && canEnable ? 'flex cursor-pointer items-start gap-3' : 'flex items-start gap-3 opacity-80'}>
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
                    disabled={!state.local || restarting || !canEnable}
                    onChange={(e) => void toggle(e.target.checked)}
                    aria-label={t('settings.network.title')}
                />
            </label>

            {!state.local && <p className="mt-3 text-xs text-status-warning">{t('settings.network.onlyLocal')}</p>}
            {state.local && !canEnable && <p className="mt-3 text-xs text-status-warning">{t('settings.network.needsPassword')}</p>}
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

            <PasswordForm local={state.local} hasPassword={state.hasPassword} onSaved={() => void load()} />
        </div>
    )
}

function PasswordForm({ local, hasPassword, onSaved }: { local: boolean; hasPassword: boolean; onSaved: () => void }) {
    const { t } = useTranslation()
    const showError = useErrorToast()
    const [password, setPassword] = useState('')
    const [repeat, setRepeat] = useState('')
    const [saving, setSaving] = useState(false)

    const problem = password ? passwordProblem(password) : null
    const mismatch = repeat !== '' && repeat !== password
    const canSave = local && !saving && password !== '' && !problem && repeat === password

    async function save(e: React.FormEvent) {
        e.preventDefault()
        if (!canSave) return
        setSaving(true)
        try {
            await systemApi.setPassword(password)
            setPassword('')
            setRepeat('')
            toast.success(t('settings.password.saved'))
            onSaved()
        } catch (err) {
            showError(err)
        } finally {
            setSaving(false)
        }
    }

    return (
        <form onSubmit={save} className="mt-4 space-y-2 border-t pt-4">
            <div className="flex items-center gap-2 text-sm font-medium">
                <KeyRound className="h-4 w-4 text-foreground/80" />
                {t('settings.password.title')}
            </div>
            <p className={hasPassword ? 'text-xs text-muted-foreground' : 'text-xs text-status-warning'}>
                {t(hasPassword ? 'settings.password.isSet' : 'settings.password.notSet')}
            </p>
            {local ? (
                <>
                    <div className="grid gap-2 sm:grid-cols-2">
                        <Input
                            type="password"
                            autoComplete="new-password"
                            placeholder={t('settings.password.new')}
                            aria-label={t('settings.password.new')}
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            aria-invalid={problem !== null}
                            className="h-8"
                        />
                        <Input
                            type="password"
                            autoComplete="new-password"
                            placeholder={t('settings.password.repeat')}
                            aria-label={t('settings.password.repeat')}
                            value={repeat}
                            onChange={(e) => setRepeat(e.target.value)}
                            aria-invalid={mismatch}
                            className="h-8"
                        />
                    </div>
                    <p className={problem || mismatch ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}>
                        {problem
                            ? t(`settings.password.problem.${problem}`)
                            : mismatch
                              ? t('settings.password.mismatch')
                              : t('settings.password.rules')}
                    </p>
                    <div className="flex justify-end">
                        <Button type="submit" size="sm" disabled={!canSave}>
                            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                            {t('settings.password.save')}
                        </Button>
                    </div>
                </>
            ) : (
                <p className="text-xs text-muted-foreground">{t('settings.password.onlyLocal')}</p>
            )}
        </form>
    )
}
