'use client'

import { useState } from 'react'
import { Loader2, ScanSearch } from 'lucide-react'
import { toast } from 'sonner'
import type { Profile } from '@core/models'
import { api, ApiClientError, encodeProfileKey } from '@lib/api'
import { useProjectStore } from '@lib/stores'
import { useTranslation } from '@/messages'
import { useErrorMessage } from '@lib/hooks'
import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'
import { Label } from '@components/ui/label'
import { AssignProfileDialog } from '@components/device/AssignProfileDialog'
import { ByteOrderDialog } from './ByteOrderDialog'

// =============================================================================
// ТИПЫ
// =============================================================================

interface IdentifyResponse {
    method: 'deviceId' | 'fingerprint' | 'none'
    profileKey: string | null
    deviceIdData: {
        vendorName?: string
        productName?: string
        productCode?: string
        majorMinorRevision?: string
    } | null
}

// =============================================================================
// КОМПОНЕНТ
// =============================================================================

export function DeviceProperties() {
    const { t } = useTranslation()
    const translateError = useErrorMessage()
    const project = useProjectStore((s) => s.project)
    const selectedId = useProjectStore((s) => s.selectedDeviceId)
    const updateDevice = useProjectStore((s) => s.updateDevice)
    const profiles = useProjectStore((s) => s.profiles)
    const removeDevice = useProjectStore((s) => s.removeDevice)
    const selectDevice = useProjectStore((s) => s.selectDevice)
    const fileName = useProjectStore((s) => s.fileName)

    const [assignDialogOpen, setAssignDialogOpen] = useState(false)
    const [byteOrderDialogOpen, setByteOrderDialogOpen] = useState(false)
    const [identifying, setIdentifying] = useState(false)

    const device = project?.devices.find((d) => d.id === selectedId)
    if (!device) return null

    const profile =
        device.status === 'identified' ? profiles[device.profileRef] : null
    const isUnknown = device.status === 'unknown'

    // ===========================================================================
    // ДЕЙСТВИЯ
    // ===========================================================================

    function handleNameChange(name: string) {
        updateDevice(device!.id, { name })
    }

    function handleEnabledChange(enabled: boolean) {
        updateDevice(device!.id, { enabled })
    }

    function handleDelete() {
        if (!confirm(t('device.delete.confirm', { name: device!.name }))) return
        removeDevice(device!.id)
        selectDevice(null)
    }

    async function handleIdentify() {
        if (!fileName || !device) return
        setIdentifying(true)
        try {
            const result = await api.post<IdentifyResponse>(
                `/api/projects/${encodeURIComponent(fileName)}/devices/${device.id}/identify`,
                { device }
            )

            if (result.method === 'none' || !result.profileKey) {
                const hint = result.deviceIdData?.vendorName
                    ? ` (${result.deviceIdData.vendorName}${
                        result.deviceIdData.productName
                            ? ` / ${result.deviceIdData.productName}`
                            : ''
                    })`
                    : ''
                toast.warning(t('device.identifyFailed') + hint)
                return
            }

            // Профиль найден — загружаем его полное содержимое и назначаем
            const profile = await api.get<Profile>(
                `/api/profiles/${encodeProfileKey(result.profileKey)}`
            )

            updateDevice(device.id, {
                status: 'identified',
                profileRef: result.profileKey,
                byteOrder: profile.defaults.byteOrder,
            } as never)

            toast.success(
                t('device.identified', {
                    name: `${profile.vendor} ${profile.model}`,
                })
            )
        } catch (e) {
            toast.error(translateError(e))
        } finally {
            setIdentifying(false)
        }
    }

    // ===========================================================================
    // РЕНДЕР
    // ===========================================================================

    return (
        <div className="p-4 space-y-4">
            <div className="flex items-center justify-between">
                <h3 className="font-medium text-sm">{t('device.properties')}</h3>
            </div>

            {/* Имя */}
            <div className="space-y-2">
                <Label htmlFor="device-name">{t('device.name')}</Label>
                <Input
                    id="device-name"
                    value={device.name}
                    onChange={(e) => handleNameChange(e.target.value)}
                />
            </div>

            {/* Адрес */}
            <div className="space-y-2">
                <Label>{t('device.address')}</Label>
                <div className="text-sm font-mono text-muted-foreground px-3 py-2 bg-muted rounded-md">
                    {'slaveId' in device.address
                        ? `slaveId: ${device.address.slaveId}`
                        : `${device.address.ip}:${device.address.unitId}`}
                </div>
            </div>

            {/* Профиль */}
            <div className="space-y-2">
                <Label>{t('device.profile')}</Label>
                {isUnknown ? (
                    <div className="space-y-2">
                        <div className="text-sm text-muted-foreground italic px-3 py-2 bg-muted rounded-md">
                            {t('device.profileNotAssigned')}
                        </div>
                        <div className="flex gap-2">
                            <Button
                                variant="outline"
                                size="sm"
                                className="flex-1"
                                onClick={() => void handleIdentify()}
                                disabled={identifying}
                            >
                                {identifying ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                    <ScanSearch className="h-3.5 w-3.5" />
                                )}
                                {t('device.identify')}
                            </Button>
                            <Button
                                variant="outline"
                                size="sm"
                                className="flex-1"
                                onClick={() => setAssignDialogOpen(true)}
                            >
                                {t('device.assignProfile')}
                            </Button>
                        </div>
                    </div>
                ) : (
                    <div className="space-y-2">
                        <div className="text-sm px-3 py-2 bg-muted rounded-md">
                            <div className="font-medium">
                                {profile?.vendor} {profile?.model}
                            </div>
                            <div className="text-xs text-muted-foreground font-mono mt-0.5">
                                v{profile?.version} · {device.profileRef}
                            </div>
                        </div>
                        <Button
                            variant="outline"
                            size="sm"
                            className="w-full"
                            onClick={() => setAssignDialogOpen(true)}
                        >
                            {t('device.changeProfile')}
                        </Button>
                    </div>
                )}
            </div>

            {/* ByteOrder */}
            {!isUnknown && device.byteOrder && (
                <div className="space-y-2">
                    <Label>{t('device.byteOrder')}</Label>
                    <div className="flex items-center gap-2">
                        <div className="flex-1 text-sm font-mono px-3 py-2 bg-muted rounded-md">
                            {formatByteOrder(device.byteOrder)}
                        </div>
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setByteOrderDialogOpen(true)}
                        >
                            {t('common.change')}
                        </Button>
                    </div>
                </div>
            )}

            {/* Enabled */}
            <div className="flex items-center gap-2 pt-2">
                <input
                    type="checkbox"
                    id="device-enabled"
                    checked={device.enabled}
                    onChange={(e) => handleEnabledChange(e.target.checked)}
                    className="h-4 w-4"
                />
                <Label htmlFor="device-enabled" className="cursor-pointer">
                    {t('device.enabled')}
                </Label>
            </div>

            {/* Удалить */}
            <div className="pt-4 border-t">
                <Button
                    variant="ghost"
                    size="sm"
                    className="text-destructive hover:text-destructive w-full"
                    onClick={handleDelete}
                >
                    {t('device.deleteDevice')}
                </Button>
            </div>

            <AssignProfileDialog
                open={assignDialogOpen}
                onOpenChange={setAssignDialogOpen}
                deviceId={device.id}
            />
            <ByteOrderDialog
                open={byteOrderDialogOpen}
                onOpenChange={setByteOrderDialogOpen}
                deviceId={device.id}
            />
        </div>
    )
}

// =============================================================================
// УТИЛИТА
// =============================================================================

function formatByteOrder(order: {
    swapBytes: boolean
    swapWords: boolean
}): string {
    const { swapBytes, swapWords } = order
    if (!swapBytes && !swapWords) return 'ABCD'
    if (swapBytes && !swapWords) return 'BADC'
    if (!swapBytes && swapWords) return 'CDAB'
    return 'DCBA'
}