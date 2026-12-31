'use client'

import { useEffect, useRef, useState } from 'react'
import { CheckCircle2, Loader2, SearchX, Wand2, X } from 'lucide-react'
import type { SerialFormat } from '@core/models'
import type { DetectAttempt, DetectResult } from '@core/protocols/modbus/detect'
import { runtimeApi } from '@lib/api'
import { useErrorMessage } from '@lib/hooks'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'

type State =
    | { kind: 'idle' }
    | { kind: 'running'; attempt: DetectAttempt | null }
    | { kind: 'found'; result: DetectResult }
    | { kind: 'none' }
    | { kind: 'failed'; message: string }

/** 19200 8E1 */
export function formatSerial(f: SerialFormat): string {
    return `${f.baudRate} ${f.dataBits}${f.parity === 'none' ? 'N' : f.parity === 'even' ? 'E' : 'O'}${f.stopBits}`
}

interface DetectFormatProps {
    environmentId: string
    port: string
    /** Найденные скорость и формат — в форму; сохраняет пользователь. */
    onFound: (format: SerialFormat) => void
}

/**
 * «Определить скорость и формат»: перебор на сервере (линия на это время отключается),
 * ход перебора — строкой, найденное подставляется в форму настроек линии.
 */
export function DetectFormat({ environmentId, port, onFound }: DetectFormatProps) {
    const { t } = useTranslation()
    const describe = useErrorMessage()
    const [state, setState] = useState<State>({ kind: 'idle' })
    const abort = useRef<AbortController | null>(null)
    useEffect(() => () => abort.current?.abort(), [])

    async function run() {
        const ac = new AbortController()
        abort.current = ac
        setState({ kind: 'running', attempt: null })
        try {
            await runtimeApi.detectFormat(
                environmentId,
                port,
                (event) => {
                    if (event.type === 'attempt') setState({ kind: 'running', attempt: event.attempt })
                    else if (event.type === 'error') setState({ kind: 'failed', message: describe(event.error) })
                    else if (event.cancelled) setState({ kind: 'idle' })
                    else if (event.result) {
                        setState({ kind: 'found', result: event.result })
                        onFound(event.result.format)
                    } else setState({ kind: 'none' })
                },
                ac.signal
            )
        } catch (e) {
            setState(ac.signal.aborted ? { kind: 'idle' } : { kind: 'failed', message: describe(e) })
        }
    }

    return (
        <div className="space-y-2 rounded-md border border-dashed p-3">
            <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium">{t('detect.title')}</div>
                    <div className="text-xs text-muted-foreground">{t('detect.hint')}</div>
                </div>
                {state.kind === 'running' ? (
                    <Button type="button" variant="ghost" size="sm" onClick={() => abort.current?.abort()}>
                        <X className="h-3.5 w-3.5" />
                        {t('common.cancel')}
                    </Button>
                ) : (
                    <Button type="button" variant="outline" size="sm" onClick={() => void run()} disabled={!port}>
                        <Wand2 className="h-3.5 w-3.5" />
                        {t('detect.run')}
                    </Button>
                )}
            </div>

            {state.kind === 'running' && (
                <div className="space-y-1.5" aria-live="polite">
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        {state.attempt
                            ? t('detect.trying', {
                                format: formatSerial(state.attempt.format),
                                unit: state.attempt.unit,
                                tried: state.attempt.tried,
                                total: state.attempt.total,
                            })
                            : t('detect.starting')}
                    </div>
                    <div className="h-1 overflow-hidden rounded-full bg-muted">
                        <div
                            className="h-full rounded-full bg-primary transition-[width]"
                            style={{ width: `${state.attempt ? (state.attempt.tried / state.attempt.total) * 100 : 0}%` }}
                        />
                    </div>
                </div>
            )}
            {state.kind === 'found' && (
                <div className="flex items-start gap-2 text-xs" aria-live="polite">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-status-online" />
                    {t('detect.found', { format: formatSerial(state.result.format), unit: state.result.unit })}
                </div>
            )}
            {state.kind === 'none' && (
                <div className="flex items-start gap-2 text-xs" aria-live="polite">
                    <SearchX className="h-3.5 w-3.5 shrink-0 text-status-warning" />
                    {t('detect.none')}
                </div>
            )}
            {state.kind === 'failed' && <div className="text-xs text-destructive">{state.message}</div>}
        </div>
    )
}
