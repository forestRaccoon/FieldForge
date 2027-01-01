import type { BenchSession, ModbusArea, ParameterValue } from '@core/models'
import { api } from './client'

/** Omit по каждому варианту объединения (обычный Omit склеил бы клиента и сервер в один тип). */
type WithoutId<T> = T extends unknown ? Omit<T, 'id'> : never

/** Настройки подключения без id — как их принимает сервер (поля по умолчанию он заполнит сам). Клиент или сервер — по role. */
export type BenchSessionInput = WithoutId<BenchSession>

export interface BenchWriteInput {
    unit: number
    area: ModbusArea
    address: number
    values: number[]
    multiple: boolean
}

const url = (id: string) => `/api/bench/${encodeURIComponent(id)}`

export const benchApi = {
    create: (input: BenchSessionInput) => api.post<{ session: BenchSession }>('/api/bench', input),
    update: (id: string, input: BenchSessionInput) => api.patch<{ session: BenchSession }>(url(id), input),
    remove: (id: string) => api.delete<{ deleted: true }>(url(id)),
    connect: (id: string, takeover = false) => api.post<{ on: boolean }>(`${url(id)}/connection`, { on: true, takeover }),
    disconnect: (id: string) => api.post<{ on: boolean }>(`${url(id)}/connection`, { on: false }),
    write: (id: string, input: BenchWriteInput) => api.post<{ written: true }>(`${url(id)}/write`, input),
    reset: (id: string) => api.post<{ reset: true }>(`${url(id)}/reset`),
    /** Параметр имитатора на сервере — каноническое значение профиля. */
    setParameter: (id: string, input: { deviceId: string; key: string; value: ParameterValue }) =>
        api.post<{ set: true }>(`${url(id)}/param`, input),
}
