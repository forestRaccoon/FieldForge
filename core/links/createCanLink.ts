import type { CanLinkConfig } from '@core/models'
import { LinkError } from './errors'
import { SlcanLink } from './SlcanLink'
import type { CanLink } from './types'

/** Новый тип адаптера: схема в link.schema.ts + ветка здесь. */
export function createCanLink(config: CanLinkConfig): CanLink {
    switch (config.adapter) {
        case 'slcan':
            return new SlcanLink({ path: config.port, serialBaudRate: config.serialBaudRate, bitrate: config.bitrate })
        case 'socketcan':
            throw new LinkError('open-failed', 'SocketCAN пока не поддерживается')
    }
}