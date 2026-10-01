import type { ComPortInfo, NetworkInterfaceInfo } from '@core/models'
import type { ProtocolAvailability } from '@core/protocols/catalog'
import { api } from './client'

export type { ProtocolAvailability }

export const systemApi = {
    ports: () => api.get<ComPortInfo[]>('/api/system/ports'),
    interfaces: () => api.get<NetworkInterfaceInfo[]>('/api/system/interfaces'),
    protocols: () => api.get<{ protocols: ProtocolAvailability[] }>('/api/runtime/protocols'),
}