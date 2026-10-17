import type { ComPortInfo, NetworkInterfaceInfo } from '@core/models'
import type { ProtocolAvailability } from '@core/protocols/catalog'
import { api } from './client'

export type { ProtocolAvailability }

export const systemApi = {
    ports: () => api.get<ComPortInfo[]>('/api/system/ports'),
    interfaces: () => api.get<NetworkInterfaceInfo[]>('/api/system/interfaces'),
    protocols: () => api.get<{ protocols: ProtocolAvailability[] }>('/api/runtime/protocols'),
    settings: () =>
        api.get<{
            settings: { networkAccess: boolean }
            hasPassword: boolean
            running: { launcher: boolean; networkAccess: boolean }
            /** Страница открыта на самом сервере (localhost) — только тогда доступ можно менять. */
            local: boolean
        }>('/api/system/settings'),
    setNetworkAccess: (networkAccess: boolean) =>
        api.put<{ restarting: boolean }>('/api/system/settings', { networkAccess }),
    setPassword: (password: string) => api.put<{ saved: true }>('/api/system/password', { password }),
    /** Обрабатывает scripts/server.mjs: только для клиентов из сети. */
    login: (password: string) => api.post<{ loggedIn: true }>('/api/auth/login', { password }),
}