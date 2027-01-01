import type { Translations } from '@/messages/types'
import type { diagnosticsRu } from '@/messages/ru/diagnostics'

export const diagnosticsEn: Translations<typeof diagnosticsRu> = {
    'diag.title': 'Line diagnostics',
    'diag.open': 'Diagnostics',
    'diag.since': 'Counters run since the line connected or the last reset. Quality is over the last 50 attempts.',
    'diag.reset': 'Reset counters',
    'diag.empty': 'No exchanges yet. Connect the line: counters start with the first poll.',
    'diag.answered': 'Answered',
    'diag.requests': 'Requests',
    'diag.timeouts': 'Timeouts',
    'diag.frame': 'Frame errors',
    'diag.frame.rtu': 'CRC errors',
    'diag.exceptions': 'Device errors',
    'diag.link': 'No connection',
    'diag.retries': 'Retries',
    'diag.latency': 'Response',
    'diag.latency.value': '{avg} / {max} ms',
    'diag.latency.hint': 'Average / longest response time',
    'diag.quality': 'Quality',
    'diag.lastError': 'Last error',
    'diag.device': 'Device',
    'diag.address': 'Address',
    'diag.noExchange': 'no exchanges',
    'diag.quality.good': 'Stable',
    'diag.quality.poor': 'Some losses',
    'diag.quality.bad': 'Barely answers',
    'diag.quality.unknown': 'Not enough data',
    'diag.card': 'Answers {percent} %, response {ms} ms',

    'detect.title': 'Line baud rate and format',
    'detect.hint': 'Tries 8 baud rates and 4 formats on the line devices\' addresses. The line disconnects meanwhile.',
    'detect.run': 'Detect',
    'detect.starting': 'Opening the port…',
    'detect.trying': 'Trying {format}, address {unit} — {tried} of {total}',
    'detect.found': 'Address {unit} answered at {format} — filled into the form, press Apply.',
    'detect.none': 'Nobody answered: check the A/B wiring, power and device addresses.',

    'diag.hint.timeout.modbus-rtu':
        'Devices do not answer: check the address, baud rate and format (parity, stop bits), A/B polarity and power. Timeouts on one device only point to its address or wiring.',
    'diag.hint.frame.modbus-rtu':
        'Replies arrive corrupted: noise or mixed formats on the line. Check the shield (grounded at one point), 120 Ω terminators at both ends, the same baud rate and parity on every device; raise the inter-frame delay.',
    'diag.hint.link.modbus-rtu': 'The COM port does not open: the adapter is unplugged or another program holds the port.',
    'diag.hint.timeout.modbus-tcp':
        'The device does not answer over the network: check the IP address, port 502 and Unit ID (for a gateway, the RS-485 address behind it); the PC must be in the same subnet.',
    'diag.hint.frame.modbus-tcp': 'Replies cannot be parsed: usually a wrong gateway Unit ID or noise on the RS-485 line behind it.',
    'diag.hint.link.modbus-tcp': 'The connection is not established: the device is off, the IP or port is wrong, or a firewall blocks it.',
    'diag.hint.timeout.bacnet-ip':
        'No BACnet reply: check the IP address, UDP port 47808, the Device Instance and the route if the device sits behind a router.',
    'diag.hint.frame.bacnet-ip': 'Replies cannot be parsed: the device does not follow the standard — check the profile and firmware.',
    'diag.hint.link.bacnet-ip': 'The UDP port does not open: another BACnet program on this PC holds it, or there is no network interface.',
    'diag.hint.exception':
        'The device answers with an error: no such register or object, access denied or a value out of range. The link itself is fine — check the profile.',
}
