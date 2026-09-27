import { SerialTransport, type ITransport } from '@core/transport'
import { type ProjectDevice } from '@core/models'
import { createLogger } from '@core/utils/logger'
import { BaseSessionManager } from './BaseSessionManager'

const log = createLogger('RtuSessionManager')

export class RtuSessionManager extends BaseSessionManager {
    /** Единственный транспорт — COM-порт. */
    private transport: ITransport | null = null

    protected async openTransports(): Promise<void> {
        if (!this.project) throw new Error('Проект не открыт')
        if (this.project.environment.type !== 'rtu') {
            throw new Error('RtuSessionManager требует RTU-окружение')
        }

        const rtu = this.project.environment.rtu

        this.transport = new SerialTransport({
            path: rtu.port,
            baudRate: rtu.baudRate,
            dataBits: rtu.dataBits,
            parity: rtu.parity,
            stopBits: rtu.stopBits,
            interFrameDelay: rtu.interFrameDelay,
        })

        await this.transport.open()
    }

    protected async closeTransports(): Promise<void> {
        if (this.transport) {
            try {
                await this.transport.close()
            } catch (e) {
                log.warn(`Ошибка закрытия транспорта: ${(e as Error).message}`)
            }
            this.transport = null
        }
    }

    protected async getTransportForDevice(_device: ProjectDevice): Promise<ITransport> {
        if (!this.transport) {
            throw new Error('Транспорт RTU не открыт')
        }
        // Все устройства на одной шине — общий транспорт
        return this.transport
    }

    getTransportDescription(): string | null {
        return this.transport?.describe() ?? null
    }

    getTransport(): ITransport | null {
        return this.transport
    }
}