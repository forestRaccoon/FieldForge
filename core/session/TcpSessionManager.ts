import { TcpTransport, type ITransport } from '@core/transport'
import { type ProjectDevice, isTcpAddress } from '@core/models'
import { createLogger } from '@core/utils/logger'
import { BaseSessionManager } from './BaseSessionManager'

const log = createLogger('TcpSessionManager')

export class TcpSessionManager extends BaseSessionManager {
    /**
     * Кэш транспортов: ключ — "ip:port", значение — открытый транспорт.
     * Один IP = одно TCP-соединение. Если за одним IP несколько unitId —
     * они делят соединение.
     */
    private transports: Map<string, ITransport> = new Map()

    protected async openTransports(): Promise<void> {
        if (!this.project) throw new Error('Проект не открыт')
        if (this.project.environment.type !== 'tcp') {
            throw new Error('TcpSessionManager требует TCP-окружение')
        }

        // Для TCP нет «одного транспорта окружения».
        // Транспорты открываются лениво при createDeviceSession.
        // Здесь ничего не делаем — соединения будут созданы по мере надобности.
    }

    protected async closeTransports(): Promise<void> {
        for (const [key, transport] of this.transports) {
            try {
                await transport.close()
            } catch (e) {
                log.warn(`Ошибка закрытия транспорта ${key}: ${(e as Error).message}`)
            }
        }
        this.transports.clear()
    }

    protected async getTransportForDevice(device: ProjectDevice): Promise<ITransport> {
        if (!this.project || this.project.environment.type !== 'tcp') {
            throw new Error('TCP-окружение не открыто')
        }

        if (!isTcpAddress(device.address)) {
            throw new Error(`Устройство ${device.id} имеет не-TCP адрес`)
        }

        const port = this.project.environment.tcp.port
        const key = `${device.address.ip}:${port}`

        // Из кэша
        const cached = this.transports.get(key)
        if (cached && cached.isOpen()) {
            return cached
        }

        // Создаём новое соединение
        const transport = new TcpTransport({
            host: device.address.ip,
            port,
        })

        await transport.open()
        this.transports.set(key, transport)

        return transport
    }

    getTransportDescription(): string | null {
        if (!this.project || this.project.environment.type !== 'tcp') return null
        const open = Array.from(this.transports.keys())
        if (open.length === 0) {
            return `tcp: ${this.project.environment.tcp.network} (нет открытых соединений)`
        }
        return `tcp: ${open.length} соединений (${open.join(', ')})`
    }

    getTransport(): ITransport | null {
        // У TCP нет единого транспорта — каждое устройство на своём IP
        return null
    }
}