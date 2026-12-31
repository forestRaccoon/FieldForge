'use client'

import { useState } from 'react'
import { RefreshCw, Usb } from 'lucide-react'
import { matchesFingerprint, portFingerprintOf, type ComPortInfo, type PortFingerprint } from '@core/models'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { FormField } from './FormField'

interface SerialPortFieldProps {
    label: string
    value: string
    fingerprint?: PortFingerprint
    ports: ComPortInfo[]
    loading: boolean
    /** CAN-адаптеры — вверху списка. */
    preferCan?: boolean
    error?: string
    onChange: (port: string, fingerprint: PortFingerprint | undefined) => void
    onRefresh: () => void
}

export function SerialPortField({
                                    label,
                                    value,
                                    fingerprint,
                                    ports,
                                    loading,
                                    preferCan,
                                    error,
                                    onChange,
                                    onRefresh,
                                }: SerialPortFieldProps) {
    const { t } = useTranslation()
    const [manual, setManual] = useState(false)
    const showManual = manual || ports.length === 0

    const sorted = preferCan
        ? [...ports].sort(
            (a, b) =>
                Number(Boolean(b.canAdapter)) - Number(Boolean(a.canAdapter)) ||
                a.path.localeCompare(b.path, undefined, { numeric: true })
        )
        : ports

    const missing = value !== '' && !ports.some((p) => p.path === value)
    // Адаптер переподключили и он получил другой номер порта
    const relocated = missing ? ports.find((p) => matchesFingerprint(p, fingerprint)) : undefined

    return (
        <FormField label={label} error={error}>
            <div className="flex gap-2">
                {showManual ? (
                    <Input
                        value={value}
                        onChange={(e) => onChange(e.target.value, undefined)}
                        placeholder="COM3 · /dev/ttyUSB0"
                        className="font-mono"
                    />
                ) : (
                    <Select
                        value={value}
                        onValueChange={(v) => {
                            const port = ports.find((p) => p.path === v)
                            onChange(v, port ? portFingerprintOf(port) : fingerprint)
                        }}
                    >
                        <SelectTrigger className={error ? 'border-destructive' : undefined}>
                            <SelectValue placeholder={t('setup.port.placeholder')} />
                        </SelectTrigger>
                        <SelectContent>
                            {missing && (
                                <SelectItem value={value}>
                                    {value} · {t('setup.port.missing')}
                                </SelectItem>
                            )}
                            {sorted.map((p) => (
                                <SelectItem key={p.path} value={p.path}>
                                    {p.path}
                                    {p.manufacturer ? ` — ${p.manufacturer}` : ''}
                                    {p.canAdapter ? ` · ${t('setup.port.canAdapter')}` : ''}
                                    {p.busyBy ? ` · ${t('setup.port.busyBy', { name: p.busyBy })}` : ''}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                )}
                <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="shrink-0"
                    onClick={onRefresh}
                    title={t('setup.port.refresh')}
                    disabled={loading}
                >
                    <RefreshCw className={loading ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} />
                </Button>
            </div>

            {relocated && (
                <div className="flex items-center gap-2 rounded-md border border-primary/30 bg-primary/10 px-2 py-1.5 text-xs">
                    <Usb className="h-3.5 w-3.5 text-primary" />
                    <span className="flex-1">{t('setup.port.relocated', { port: relocated.path })}</span>
                    <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-6 px-2 text-xs"
                        onClick={() => onChange(relocated.path, portFingerprintOf(relocated))}
                    >
                        {t('setup.port.useRelocated', { port: relocated.path })}
                    </Button>
                </div>
            )}

            {ports.length === 0 && !loading && <p className="text-xs text-muted-foreground">{t('setup.port.none')}</p>}
            {ports.length > 0 && (
                <button
                    type="button"
                    onClick={() => setManual((m) => !m)}
                    className="text-xs text-primary underline-offset-4 hover:underline"
                >
                    {manual ? t('setup.port.list') : t('setup.port.manual')}
                </button>
            )}
        </FormField>
    )
}