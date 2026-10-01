'use client'

import { RefreshCw } from 'lucide-react'
import { MAX_SCAN_HOSTS, getCidrHostCount, parseCidr, type IpLinkConfig, type NetworkInterfaceInfo } from '@core/models'
import { formatInterfaceLabel, getInterfaceKey, sortInterfaces } from '@lib/utils/interfaces'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'
import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { FormField } from './FormField'
import type { FormErrors } from './environment-form'

const MISSING_KEY = '__missing__'

interface InterfaceFieldProps {
    link: IpLinkConfig
    interfaces: NetworkInterfaceInfo[]
    loading: boolean
    errors: FormErrors
    onChange: (link: IpLinkConfig) => void
    onRefresh: () => void
}

export function InterfaceField({ link, interfaces, loading, errors, onChange, onRefresh }: InterfaceFieldProps) {
    const { t, tp } = useTranslation()
    const sorted = sortInterfaces(interfaces)

    const current =
        interfaces.find((i) => i.name === link.interfaceName && i.cidr === link.network) ??
        interfaces.find((i) => i.name === link.interfaceName)
    const selectedKey = current ? getInterfaceKey(current) : link.interfaceName ? MISSING_KEY : ''

    const cidr = parseCidr(link.network)
    const hosts = cidr ? getCidrHostCount(cidr.prefix) : null

    return (
        <>
            <FormField label={t('setup.interface')} error={errors['link.interfaceName']}>
                <div className="flex gap-2">
                    <Select
                        value={selectedKey}
                        onValueChange={(key) => {
                            const iface = interfaces.find((i) => getInterfaceKey(i) === key)
                            if (!iface) return
                            onChange({
                                ...link,
                                interfaceName: iface.name,
                                network: iface.cidr,
                                interfaceFingerprint: iface.mac ? { macAddress: iface.mac } : undefined,
                            })
                        }}
                    >
                        <SelectTrigger className={errors['link.interfaceName'] ? 'border-destructive' : undefined}>
                            <SelectValue placeholder={t('setup.interface.placeholder')} />
                        </SelectTrigger>
                        <SelectContent>
                            {selectedKey === MISSING_KEY && (
                                <SelectItem value={MISSING_KEY}>
                                    {link.interfaceName} · {t('setup.interface.missing')}
                                </SelectItem>
                            )}
                            {sorted.map((i) => (
                                <SelectItem
                                    key={getInterfaceKey(i)}
                                    value={getInterfaceKey(i)}
                                    disabled={i.isApipa}
                                    className={cn(i.isVirtual && 'text-muted-foreground')}
                                >
                                    {formatInterfaceLabel(i, t)}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="shrink-0"
                        onClick={onRefresh}
                        disabled={loading}
                        title={t('common.refresh')}
                    >
                        <RefreshCw className={loading ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} />
                    </Button>
                </div>
                {interfaces.length === 0 && !loading && (
                    <p className="text-xs text-muted-foreground">{t('setup.interface.none')}</p>
                )}
            </FormField>

            <FormField
                label={t('setup.network')}
                error={errors['link.network']}
                hint={
                    hosts === null ? (
                        t('setup.network.hint')
                    ) : hosts > MAX_SCAN_HOSTS ? (
                        <span className="text-status-warning">{t('setup.network.tooLarge', { max: MAX_SCAN_HOSTS })}</span>
                    ) : (
                        `${t('setup.network.hint')} ${tp('count.hosts', hosts)}.`
                    )
                }
            >
                <Input
                    value={link.network}
                    onChange={(e) => onChange({ ...link, network: e.target.value.trim() })}
                    placeholder="192.168.1.0/24"
                    className={cn('font-mono', errors['link.network'] && 'border-destructive')}
                />
            </FormField>
        </>
    )
}