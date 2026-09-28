'use client'

import { useCallback, useState } from 'react'
import { toast } from 'sonner'
import { api, ApiClientError } from '@lib/api'
import { useProjectStore } from '@lib/stores'

// =============================================================================
// ТИПЫ
// =============================================================================

interface ReadResponse {
    deviceId: string
    values: Record<string, number>
    errors: Array<{ key: string; message: string }>
    readAt: string
}

interface WriteResponse {
    deviceId: string
    written: string[]
    errors: Array<{ key: string; message: string }>
    writtenAt: string
}

// =============================================================================
// ХУК
// =============================================================================

export function useDeviceParameters(deviceId: string | null) {
    const fileName = useProjectStore((s) => s.fileName)
    const updateDevice = useProjectStore((s) => s.updateDevice)

    const [reading, setReading] = useState(false)
    const [writing, setWriting] = useState(false)

    // ===========================================================================
    // ХЕЛПЕР: получить актуальный device из стора
    // ===========================================================================

    function getCurrentDevice() {
        if (!deviceId) return null
        return (
            useProjectStore.getState().project?.devices.find((d) => d.id === deviceId) ??
            null
        )
    }

    // ===========================================================================
    // ЧТЕНИЕ
    // ===========================================================================

    const read = useCallback(
        async (keys?: string[], section?: string): Promise<boolean> => {
            if (!deviceId || !fileName) return false

            const device = getCurrentDevice()
            if (!device) {
                toast.error('Устройство не найдено в проекте')
                return false
            }

            setReading(true)
            try {
                const body: Record<string, unknown> = { device }
                if (keys) body.keys = keys
                else if (section) body.section = section

                const result = await api.post<ReadResponse>(
                    `/api/projects/${encodeURIComponent(fileName)}/devices/${deviceId}/read`,
                    body
                )

                // Обновляем значения в проекте
                const currentValues =
                    device.status === 'identified' ? device.values : {}
                updateDevice(deviceId, {
                    values: { ...currentValues, ...result.values },
                } as never)

                if (result.errors.length > 0) {
                    toast.warning(
                        `Прочитано с ошибками: ${result.errors.length} параметров не ответили`
                    )
                }

                return true
            } catch (e) {
                const message = e instanceof ApiClientError ? e.message : 'Ошибка чтения'
                toast.error(message)
                return false
            } finally {
                setReading(false)
            }
        },
        [deviceId, fileName, updateDevice]
    )

    // ===========================================================================
    // ЗАПИСЬ
    // ===========================================================================

    const write = useCallback(
        async (values?: Record<string, number>): Promise<boolean> => {
            if (!deviceId || !fileName) return false

            const device = getCurrentDevice()
            if (!device) {
                toast.error('Устройство не найдено в проекте')
                return false
            }

            const editedValues =
                useProjectStore.getState().editedValues[deviceId] ?? {}
            const toWrite = values ?? editedValues

            if (Object.keys(toWrite).length === 0) return true

            setWriting(true)
            try {
                const result = await api.post<WriteResponse>(
                    `/api/projects/${encodeURIComponent(fileName)}/devices/${deviceId}/write`,
                    { device, values: toWrite }
                )

                // Обновляем values в проекте
                const currentValues =
                    device.status === 'identified' ? device.values : {}

                const updatedValues = { ...currentValues }
                for (const key of result.written) {
                    updatedValues[key] = toWrite[key]
                }
                updateDevice(deviceId, { values: updatedValues } as never)

                // Чистим успешно записанные правки
                for (const key of result.written) {
                    useProjectStore.getState().clearEditedValue(deviceId, key)
                }

                if (result.errors.length > 0) {
                    const failedList = result.errors.map((e) => e.key).join(', ')
                    toast.warning(`Не удалось записать: ${failedList}`)
                    return false
                }

                toast.success(`Записано параметров: ${result.written.length}`)
                return true
            } catch (e) {
                const message = e instanceof ApiClientError ? e.message : 'Ошибка записи'
                toast.error(message)
                return false
            } finally {
                setWriting(false)
            }
        },
        [deviceId, fileName, updateDevice]
    )

    return { read, write, reading, writing }
}