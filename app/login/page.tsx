'use client'

import { useEffect, useState } from 'react'
import { Eye, EyeOff, Loader2, LogIn } from 'lucide-react'
import { LOCALES } from '@core/models'
import { systemApi } from '@lib/api'
import { describeError } from '@lib/i18n/errors'
import { useLocaleStore } from '@lib/stores'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'
import { Label } from '@components/ui/label'
import { Logo } from '@components/ui/logo'

/** Вход для клиентов из локальной сети; на самом сервере (localhost) пароль не спрашивается. */
export default function LoginPage() {
    const { t, locale } = useTranslation()
    const setLocale = useLocaleStore((s) => s.setLocale)
    const [password, setPassword] = useState('')
    const [visible, setVisible] = useState(false)
    const [capsLock, setCapsLock] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [busy, setBusy] = useState(false)
    // Адрес сервера — только в браузере: на сервере window нет, разметка гидрации совпадёт
    const [host, setHost] = useState('')
    useEffect(() => setHost(window.location.host), [])

    async function submit(e: React.FormEvent) {
        e.preventDefault()
        setBusy(true)
        setError(null)
        try {
            await systemApi.login(password)
            window.location.assign('/')
        } catch (err) {
            setError(describeError(err, t))
            setBusy(false)
        }
    }

    return (
        <div className="relative flex min-h-full items-center justify-center overflow-hidden bg-canvas p-6">
            {/* Фон — сетка холста, как на схеме проекта */}
            <div
                aria-hidden
                className="pointer-events-none fixed inset-0"
                style={{
                    backgroundImage:
                        'linear-gradient(hsl(var(--canvas-grid-minor)) 1px, transparent 1px), linear-gradient(90deg, hsl(var(--canvas-grid-minor)) 1px, transparent 1px)',
                    backgroundSize: '24px 24px',
                }}
            />
            <form onSubmit={submit} className="relative w-full max-w-sm space-y-5 rounded-lg border bg-card p-7 shadow-float">

                {/* Меню приложения со сменой языка до входа скрыто — переключатель здесь */}
                <div className="absolute right-3 top-3 flex gap-0.5 text-xs" aria-label={t('shell.language')}>
                    {LOCALES.map((l) => (
                        <button
                            key={l}
                            type="button"
                            onClick={() => {
                                setLocale(l)
                                setError(null)
                            }}
                            aria-pressed={l === locale}
                            className={cn(
                                'rounded px-2 py-1 font-medium uppercase transition-colors',
                                l === locale ? 'bg-accent text-foreground' : 'text-muted-foreground hover:text-foreground'
                            )}
                        >
                            {l}
                        </button>
                    ))}
                </div>

                <div className="flex flex-col items-center gap-3 pt-2 text-center">
                    <Logo height={40} alt={t('app.name')} />
                    <h1 className="text-lg font-semibold">{t('login.title')}</h1>
                    <p className="text-xs text-muted-foreground">{t('login.hint')}</p>
                </div>

                <div className="space-y-1.5">
                    <Label htmlFor="login-password">{t('login.password')}</Label>
                    <div className="relative">
                        <Input
                            id="login-password"
                            type={visible ? 'text' : 'password'}
                            autoComplete="current-password"
                            autoFocus
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            onKeyUp={(e) => setCapsLock(e.getModifierState('CapsLock'))}
                            aria-invalid={error !== null}
                            aria-describedby="login-status"
                            className="h-10 pr-10"
                        />
                        <button
                            type="button"
                            onClick={() => setVisible((v) => !v)}
                            aria-label={t(visible ? 'login.hide' : 'login.show')}
                            title={t(visible ? 'login.hide' : 'login.show')}
                            className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted-foreground transition-colors hover:text-foreground"
                        >
                            {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                    </div>
                    <div id="login-status" className="min-h-4 text-xs" role={error ? 'alert' : undefined}>
                        {error ? (
                            <span className="text-destructive">{error}</span>
                        ) : (
                            capsLock && <span className="text-status-warning">{t('login.capsLock')}</span>
                        )}
                    </div>
                </div>

                <Button type="submit" size="lg" disabled={busy || !password} className="w-full">
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogIn className="h-4 w-4" />}
                    {t('login.submit')}
                </Button>

                {host && (
                    <div className="flex items-center justify-center gap-2 border-t pt-4 font-mono text-2xs text-muted-foreground">
                        <span className="h-2 w-2 rounded-full bg-status-online" />
                        {t('login.server', { host })}
                    </div>
                )}
            </form>
        </div>
    )
}
