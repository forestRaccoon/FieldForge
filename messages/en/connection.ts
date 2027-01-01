import type { Translations } from '@/messages/types'
import type { connectionRu } from '@/messages/ru/connection'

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
    'connection.busy': '{link} is used by project "{name}"',
    'connection.busy.title': 'Line {link} is waiting for the port',
    'connection.busy.text':
        'Project "{name}" holds the port. The line connects by itself once the port is free. If you take the port now, the line in that project disconnects.',
    'connection.takenBy': 'Project "{name}" took the port',
    'connection.takenBy.title': 'Line {link} is disconnected',
    'connection.takenBy.text': 'Project "{name}" took the port. To work with this line again, take the port back.',
    'connection.takeover': 'Take the port',
    'connection.takeover.done': 'Port {link} now belongs to this project',
    'connection.hide': 'Hide',
    'connection.endpoints': 'Connections: {ok} of {total}',

    'stream.lost': 'Lost connection to the application server. Reconnecting…',
    'stream.restored': 'Connection to the server restored',

    'link.serial': 'COM port',
    'link.ip': 'Network',
    'link.can': 'CAN adapter',
}