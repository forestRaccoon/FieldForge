'use client'

import { useCallback, useState } from 'react'
import { toast } from 'sonner'
import { api, ApiClientError } from '@lib/api'
import { useProjectStore } from '@lib/stores'
import type { ProjectDevice } from '@core/models'

// =============================================================================
// ТИПЫ ОТВЕТОВ API
// =============================================================================

interface ReadResponse {
    deviceId: string
    values: Record<string, number>
    errors: Array<{ key: string; message: string }>
    readAt: string
}

interface ConnectionChange {
    role:
        | 'slaveId'
        | 'rtu.baudRate'
        | 'rtu.dataBits'
        | 'rtu.parity'
        | 'rtu.stopBits'
    value: number
}

interface WriteResponse {
    deviceId: string
    written: string[]
    errors: Array<{ key: string; message: string }>
    writtenAt: string
    connectionChanges: ConnectionChange[]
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
    // ХЕЛПЕР: свежий device из стора
    // ===========================================================================

    function getCurrentDevice(): ProjectDevice | null {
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

                // 1. Обновляем values
                const currentValues =
                    device.status === 'identified' ? device.values : {}
                const updatedValues = { ...currentValues }
                for (const key of result.written) {
                    updatedValues[key] = toWrite[key]
                }
                updateDevice(deviceId, { values: updatedValues } as never)

                // 2. Чистим правки
                for (const key of result.written) {
                    useProjectStore.getState().clearEditedValue(deviceId, key)
                }

                // 3. Если были изменения подключения — обновляем проект
                //    и явно просим бэкенд пересоздать сессию
                const hasConnectionChanges =
                    result.connectionChanges && result.connectionChanges.length > 0

                if (hasConnectionChanges) {
                    await applyConnectionChanges(
                        fileName,
                        deviceId,
                        device,
                        result.connectionChanges
                    )
                }

                // 4. Обрабатываем ошибки
                if (result.errors.length > 0) {
                    const failedList = result.errors.map((e) => e.key).join(', ')
                    toast.warning(`Не удалось записать: ${failedList}`)
                    return false
                }

                if (!hasConnectionChanges) {
                    toast.success(`Записано параметров: ${result.written.length}`)
                }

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

    // ===========================================================================
    // ПРИМЕНЕНИЕ ИЗМЕНЕНИЙ ПОДКЛЮЧЕНИЯ
    // ===========================================================================

    /**
     * Обновляет проект в сторе и явно пересоздаёт сессию на бэкенде.
     *
     * Это нужно, потому что после смены slaveId фоновая поллер статуса
     * продолжает долбить старый адрес, пока кто-то не сделает read/write.
     * Мы делаем это явно через эндпоинт /reconnect.
     */
    async function applyConnectionChanges(
        currentFileName: string,
        currentDeviceId: string,
        currentDevice: ProjectDevice,
        changes: ConnectionChange[]
    ) {
        // Строим обновлённое устройство (мутируем локально)
        let updatedDevice: ProjectDevice = currentDevice

        for (const change of changes) {
            switch (change.role) {
                case 'slaveId': {
                    if (
                        updatedDevice.status === 'identified' &&
                        'slaveId' in updatedDevice.address
                    ) {
                        updatedDevice = {
                            ...updatedDevice,
                            address: { slaveId: change.value },
                        }
                    }
                    break
                }

                // Остальные роли пока не поддерживаются на уровне проекта —
                // для них пользователь переоткрывает проект вручную
                case 'rtu.baudRate':
                case 'rtu.dataBits':
                case 'rtu.parity':
                case 'rtu.stopBits':
                    break
            }
        }

        // Если адрес действительно поменялся — обновляем стор
        const addressChanged = updatedDevice !== currentDevice

        if (addressChanged) {
            updateDevice(currentDeviceId, {
                address: updatedDevice.address,
            } as never)

            // Явно просим бэкенд пересоздать сессию с новым адресом
            try {
                await api.post(
                    `/api/projects/${encodeURIComponent(
                        currentFileName
                    )}/devices/${currentDeviceId}/reconnect`,
                    { device: updatedDevice }
                )

                // Достаём новый slaveId для тоста
                const newSlaveId =
                    'slaveId' in updatedDevice.address
                        ? updatedDevice.address.slaveId
                        : null

                if (newSlaveId !== null) {
                    toast.info(
                        `Адрес устройства изменён на ${newSlaveId}. Устройство доступно по новому адресу.`
                    )
                }
            } catch (e) {
                console.warn('Не удалось пересоздать сессию:', e)
                toast.warning(
                    'Адрес изменён, но переподключение не удалось. Переоткройте проект.'
                )
            }
        } else {
            // Изменения были, но не касаются адреса
            for (const change of changes) {
                if (
                    change.role === 'rtu.baudRate' ||
                    change.role === 'rtu.dataBits' ||
                    change.role === 'rtu.parity' ||
                    change.role === 'rtu.stopBits'
                ) {
                    toast.info(
                        `Параметр связи изменён. Переоткройте проект для применения.`
                    )
                    break
                }
            }
        }
    }

    return { read, write, reading, writing }
}