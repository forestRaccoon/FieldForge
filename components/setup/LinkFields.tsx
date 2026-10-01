'use client'

import {
    BACNET_MSTP_BAUD_RATES,
    CANOPEN_BITRATES,
    STANDARD_BAUD_RATES,
    type CanLinkConfig,
    type EnvironmentKind,
    type Parity,
    type SerialLinkConfig,
} from '@core/models'
import type { SystemResources } from '@lib/hooks'
import { useTranslation, type Translate } from '@/messages'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { FormField } from './FormField'
import { InterfaceField } from './InterfaceField'
import { SerialPortField } from './SerialPortField'
import type { FormErrors, LinkDraft } from './environment-form'

const SLCAN_SERIAL_BAUDS = [115200, 230400, 460800, 921600, 1000000, 2000000]

interface LinkFieldsProps {
    kind: EnvironmentKind
    link: LinkDraft
    errors: FormErrors
    resources: SystemResources
    onChange: (link: LinkDraft) => void
}

/** Поля физического интерфейса: COM-порт, сеть или CAN-адаптер — по типу канала протокола. */
export function LinkFields({ kind, link, errors, resources, onChange }: LinkFieldsProps) {
    switch (link.type) {
        case 'serial':
            return <SerialFields kind={kind} link={link} errors={errors} resources={resources} onChange={onChange} />
        case 'ip':
            return (
                <InterfaceField
                    link={link}
                    interfaces={resources.interfaces}
                    loading={resources.loading}
                    errors={errors}
                    onChange={onChange}
                    onRefresh={() => void resources.refresh()}
                />
            )
        case 'can':
            return <CanFields link={link} errors={errors} resources={resources} onChange={onChange} />
    }
}

// =============================================================================
// COM-ПОРТ
// =============================================================================

interface SerialFieldsProps {
    kind: EnvironmentKind
    link: SerialLinkConfig
    errors: FormErrors
    resources: SystemResources
    onChange: (link: LinkDraft) => void
}

function SerialFields({ kind, link, errors, resources, onChange }: SerialFieldsProps) {
    const { t } = useTranslation()
    const bauds: readonly number[] = kind === 'bacnet-mstp' ? BACNET_MSTP_BAUD_RATES : STANDARD_BAUD_RATES
    const baudOptions = bauds.includes(link.baudRate) ? [...bauds] : [...bauds, link.baudRate].sort((a, b) => a - b)

    return (
        <>
            <SerialPortField
                label={t('setup.port')}
                value={link.port}
                fingerprint={link.portFingerprint}
                ports={resources.ports}
                loading={resources.loading}
                error={errors['link.port']}
                onChange={(port, portFingerprint) => onChange({ ...link, port, portFingerprint })}
                onRefresh={() => void resources.refresh()}
            />

            <div className="grid grid-cols-2 gap-3">
                <FormField label={t('setup.baudRate')}>
                    <Select value={String(link.baudRate)} onValueChange={(v) => onChange({ ...link, baudRate: Number(v) })}>
                        <SelectTrigger>
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            {baudOptions.map((rate) => (
                                <SelectItem key={rate} value={String(rate)}>
                                    {t('setup.baudUnit', { rate })}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </FormField>

                <FormField label={t('setup.parity')}>
                    <Select value={link.parity} onValueChange={(v) => onChange({ ...link, parity: v as Parity })}>
                        <SelectTrigger>
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="none">{t('setup.parity.none')}</SelectItem>
                            <SelectItem value="even">{t('setup.parity.even')}</SelectItem>
                            <SelectItem value="odd">{t('setup.parity.odd')}</SelectItem>
                        </SelectContent>
                    </Select>
                </FormField>

                <FormField label={t('setup.dataBits')}>
                    <Select
                        value={String(link.dataBits)}
                        onValueChange={(v) => onChange({ ...link, dataBits: v === '7' ? 7 : 8 })}
                    >
                        <SelectTrigger>
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="8">8</SelectItem>
                            <SelectItem value="7">7</SelectItem>
                        </SelectContent>
                    </Select>
                </FormField>

                <FormField label={t('setup.stopBits')}>
                    <Select
                        value={String(link.stopBits)}
                        onValueChange={(v) => onChange({ ...link, stopBits: v === '2' ? 2 : 1 })}
                    >
                        <SelectTrigger>
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="1">1</SelectItem>
                            <SelectItem value="2">2</SelectItem>
                        </SelectContent>
                    </Select>
                </FormField>
            </div>
        </>
    )
}

// =============================================================================
// CAN-АДАПТЕР
// =============================================================================

function formatBitrate(bps: number, t: Translate): string {
    return bps >= 1_000_000 ? t('setup.can.mbit', { value: bps / 1_000_000 }) : t('setup.can.kbit', { value: bps / 1000 })
}

interface CanFieldsProps {
    link: CanLinkConfig
    errors: FormErrors
    resources: SystemResources
    onChange: (link: LinkDraft) => void
}

function CanFields({ link, errors, resources, onChange }: CanFieldsProps) {
    const { t } = useTranslation()

    return (
        <>
            <FormField label={t('setup.can.adapter')} hint={t('setup.can.hint')}>
                <Select value={link.adapter} onValueChange={() => undefined}>
                    <SelectTrigger>
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="slcan">{t('setup.can.slcan')}</SelectItem>
                        <SelectItem value="socketcan" disabled>
                            {t('setup.can.socketcan')} · {t('setup.protocol.soon')}
                        </SelectItem>
                    </SelectContent>
                </Select>
            </FormField>

            {link.adapter === 'slcan' && (
                <SerialPortField
                    label={t('setup.can.port')}
                    value={link.port}
                    fingerprint={link.portFingerprint}
                    ports={resources.ports}
                    loading={resources.loading}
                    preferCan
                    error={errors['link.port']}
                    onChange={(port, portFingerprint) => onChange({ ...link, port, portFingerprint })}
                    onRefresh={() => void resources.refresh()}
                />
            )}

            <div className="grid grid-cols-2 gap-3">
                <FormField label={t('setup.can.bitrate')}>
                    <Select value={String(link.bitrate)} onValueChange={(v) => onChange({ ...link, bitrate: Number(v) })}>
                        <SelectTrigger>
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            {CANOPEN_BITRATES.map((b) => (
                                <SelectItem key={b} value={String(b)}>
                                    {formatBitrate(b, t)}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </FormField>

                {link.adapter === 'slcan' && (
                    <FormField label={t('setup.can.serialBaud')} hint={t('setup.can.serialBaudHint')}>
                        <Select
                            value={String(link.serialBaudRate)}
                            onValueChange={(v) => onChange({ ...link, serialBaudRate: Number(v) })}
                        >
                            <SelectTrigger>
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                {(SLCAN_SERIAL_BAUDS.includes(link.serialBaudRate)
                                        ? SLCAN_SERIAL_BAUDS
                                        : [...SLCAN_SERIAL_BAUDS, link.serialBaudRate].sort((a, b) => a - b)
                                ).map((rate) => (
                                    <SelectItem key={rate} value={String(rate)}>
                                        {t('setup.baudUnit', { rate })}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </FormField>
                )}
            </div>
        </>
    )
}