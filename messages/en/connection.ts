import type { Translations } from '../types'
import type { connectionRu } from '../ru/connection'

export const connectionEn: Translations<typeof connectionRu> = {
    'connection.state.stopped': 'Disconnected',
    'connection.state.connecting': 'Connecting…',
    'connection.state.connected': 'Connected',
    'connection.state.error': 'Connection error',

    'connection.connect': 'Connect equipment',
    'connection.disconnect': 'Disconnect equipment',
    'connection.settings': 'Connection settings',
    'connection.connected': 'Equipment connected',
    'connection.disconnected': 'Equipment disconnected',
    'connection.connectFailed': 'Failed to connect to equipment',
    'connection.endpoints': 'Connections: {ok} of {total}',

    'stream.lost': 'Lost connection to the application server. Reconnecting…',
    'stream.restored': 'Connection to the server restored',

    'link.serial': 'COM port',
    'link.ip': 'Network',
    'link.can': 'CAN adapter',
}