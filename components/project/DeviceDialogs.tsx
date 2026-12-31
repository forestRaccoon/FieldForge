'use client'

import { useEffect } from 'react'
import { create } from 'zustand'
import { ConfigureDialog } from '@components/canvas/ConfigureDialog'
import { CommissioningDialog } from '@components/commissioning/CommissioningDialog'
import { ApplyTemplateDialog } from './ApplyTemplateDialog'
import { AssignProfileDialog } from './AssignProfileDialog'
import { BatchTemplateDialog } from './BatchTemplateDialog'
import { ByteOrderDialog } from './ByteOrderDialog'
import { CopyValuesDialog } from './CopyValuesDialog'
import { DriftDialog } from './DriftDialog'
import { SaveTemplateDialog } from './SaveTemplateDialog'

// =============================================================================
// ОКНА УСТРОЙСТВА — ОДНО МЕСТО ДЛЯ СХЕМЫ, ПАНЕЛИ СВОЙСТВ И ОКНА ПАРАМЕТРОВ
// =============================================================================

export type DeviceDialogType =
    | 'assign'
    | 'byteOrder'
    | 'copy'
    | 'saveTemplate'
    | 'applyTemplate'
    | 'batch'
    | 'drift'
    | 'commissioning'

export interface DeviceDialogRequest {
    type: DeviceDialogType
    deviceId: string
    /** Профили-кандидаты после «Определить» (назначение профиля). */
    candidates?: string[]
    /** Выделенные на схеме устройства (пакетная настройка). */
    selection?: string[]
}

interface DeviceDialogsState {
    /** Окно параметров; поверх него может открыться ещё одно окно устройства (быстрый запуск). */
    configureId: string | null
    /** Только изменённые параметры при открытии («Записать N» в панели). */
    configureEdited: boolean
    dialog: DeviceDialogRequest | null
}

export const useDeviceDialogs = create<DeviceDialogsState>(() => ({ configureId: null, configureEdited: false, dialog: null }))

export function openConfigure(deviceId: string, options: { edited?: boolean } = {}): void {
    useDeviceDialogs.setState({ configureId: deviceId, configureEdited: options.edited ?? false })
}

export function openDeviceDialog(request: DeviceDialogRequest): void {
    useDeviceDialogs.setState({ dialog: request })
}

const NO_SELECTION: string[] = []

export function DeviceDialogsHost() {
    const configureId = useDeviceDialogs((s) => s.configureId)
    const configureEdited = useDeviceDialogs((s) => s.configureEdited)
    const dialog = useDeviceDialogs((s) => s.dialog)

    // Проект закрыт — окна не переживают его
    useEffect(() => () => useDeviceDialogs.setState({ configureId: null, configureEdited: false, dialog: null }), [])

    const close = (open: boolean) => !open && useDeviceDialogs.setState({ dialog: null })
    const id = dialog?.deviceId ?? ''

    return (
        <>
            <ConfigureDialog
                deviceId={configureId}
                editedOnly={configureEdited}
                onClose={() => useDeviceDialogs.setState({ configureId: null })}
            />
            {dialog && (
                <>
                    <AssignProfileDialog open={dialog.type === 'assign'} onOpenChange={close} deviceId={id} candidates={dialog.candidates} />
                    <ByteOrderDialog open={dialog.type === 'byteOrder'} onOpenChange={close} deviceId={id} />
                    <CopyValuesDialog open={dialog.type === 'copy'} onOpenChange={close} deviceId={id} />
                    <SaveTemplateDialog open={dialog.type === 'saveTemplate'} onOpenChange={close} deviceId={id} />
                    <ApplyTemplateDialog open={dialog.type === 'applyTemplate'} onOpenChange={close} deviceId={id} />
                    <BatchTemplateDialog
                        open={dialog.type === 'batch'}
                        onOpenChange={close}
                        deviceId={id}
                        selection={dialog.selection ?? NO_SELECTION}
                    />
                    <DriftDialog open={dialog.type === 'drift'} onOpenChange={close} deviceId={id} />
                    <CommissioningDialog open={dialog.type === 'commissioning'} onOpenChange={close} deviceId={id} />
                </>
            )}
        </>
    )
}
