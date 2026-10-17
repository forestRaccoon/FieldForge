'use client'

import { useState } from 'react'
import { Loader2, LockKeyhole } from 'lucide-react'
import { systemApi } from '@lib/api'
import { describeError } from '@lib/i18n/errors'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'
import { Label } from '@components/ui/label'
import { Logo } from '@components/ui/logo'

/** Вход для клиентов из локальной сети; на самом сервере (localhost) пароль не спрашивается. */
export default function LoginPage() {
    const { t } = useTranslation()
    const [password, setPassword] = useState('')
    const [error, setError] = useState<string | null>(null)
    const [busy, setBusy] = useState(false)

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
        <div className="relative flex min-h-full items-center justify-center overflow-hidden p-6">
            {/* Фон чуть размыт и выходит за края: размытие не даёт светлой каймы */}
            <div aria-hidden className="pointer-events-none fixed -inset-5 bg-[url('/login-bg.svg')] bg-cover bg-center blur-[2px]" />
            <form
                onSubmit={submit}
                className="relative w-full max-w-sm space-y-5 rounded-xl border border-white/10 bg-card/60 p-6 shadow-2xl shadow-black/50 backdrop-blur-md"
            >
                <div className="flex flex-col items-center gap-3 text-center">
                    <Logo height={40} alt={t('app.name')} />
                    <h1 className="text-lg font-semibold">{t('login.title')}</h1>
                    <p className="text-xs text-muted-foreground">{t('login.hint')}</p>
                </div>
                <div className="space-y-1.5">
                    <Label htmlFor="login-password">{t('login.password')}</Label>
                    <Input
                        id="login-password"
                        type="password"
                        autoComplete="current-password"
                        autoFocus
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        aria-invalid={error !== null}
                    />
                    {error && (
                        <p role="alert" className="text-xs text-destructive">
                            {error}
                        </p>
                    )}
                </div>
                <Button type="submit" className="w-full" disabled={busy || !password}>
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <LockKeyhole className="h-4 w-4" />}
                    {t('login.submit')}
                </Button>
            </form>
        </div>
    )
}
