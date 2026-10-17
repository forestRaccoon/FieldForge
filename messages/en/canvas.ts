import type { Translations } from '../types'
import type { canvasRu } from '../ru/canvas'

export const canvasEn: Translations<typeof canvasRu> = {
    'canvas.host': 'PC',
    'canvas.hostHint': 'Configuration workstation',
    'canvas.noProtocols': 'Right-click the PC to add a protocol',
    'canvas.unknown': 'Unknown',
    'canvas.detached': 'Not connected to the PC',
    'canvas.add': 'Add',
    'canvas.addProtocol': 'Add protocol',
    'canvas.protocolAdded': '{protocol} added',
    'canvas.removeProtocolConfirm':
        '{protocol} will be removed from the PC together with the wires to its port. Devices on the line stay on the diagram but are no longer polled.',
    'canvas.overlap': 'Another node is already here — move cancelled',
    'canvas.wireRejected': 'These ports cannot be connected',
    'canvas.help':
        'Right-click — menu · Shift + drag — move · Shift + box — select · Ctrl + click — add to selection · Ctrl+C / Ctrl+V · Delete — remove selection',
    'canvas.note.placeholder': 'Comment…',
    'canvas.menu.addNote': 'Add comment',
    'canvas.menu.editNote': 'Edit',
    'canvas.menu.removeNote': 'Remove comment',
    'canvas.menu.copy': 'Copy',
    'canvas.menu.copySelected': 'Copy selection ({count})',
    'canvas.menu.paste': 'Paste',
    'canvas.menu.removeSelected': 'Remove selection ({count})',
    'canvas.copied': 'Copied: {count}',
    'canvas.copySuffix': 'copy',
    'canvas.removeSelected.title': 'Remove selection',
    'canvas.removeSelected.text':
        'Devices: {devices}, comments: {notes}. Lines through removed devices are joined directly. Undo — Ctrl+Z.',

    'canvas.port.unavailable': 'Protocol is not supported yet — the line is not polled',
    'canvas.port.busy': '{link} is already used by {protocol}. A second protocol needs its own adapter (COM port).',

    'canvas.menu.addDevice': 'Add device',
    'canvas.menu.vfd': 'Drive (VFD)',
    'canvas.menu.valve': 'Valve',
    'canvas.menu.loading': 'Loading catalog…',
    'canvas.menu.noProfiles': 'No profiles in the catalog',
    'canvas.menu.connectAll': 'Connect all lines',
    'canvas.menu.disconnectAll': 'Disconnect all lines',
    'canvas.menu.fit': 'Fit diagram',
    'canvas.menu.configureProtocol': 'Protocol settings…',
    'canvas.menu.scan': 'Scan line…',
    'canvas.menu.needsConnection': 'offline',
    'canvas.menu.removeProtocol': 'Remove protocol',
    'canvas.menu.configure': 'Configure',
    'canvas.menu.properties': 'Properties',
    'canvas.menu.excludePolling': 'Exclude from polling',
    'canvas.menu.includePolling': 'Include in polling',
    'canvas.menu.detach': 'Disconnect wires',
    'canvas.menu.removeWire': 'Remove wire',

    'canvas.newDevice.title': 'Unknown device',
    'canvas.newDevice.text': 'Assign a profile later or identify the device over the selected protocol.',
    'canvas.newDevice.protocols': 'Supported protocols',
    'canvas.newDevice.protocolsRequired': 'Select at least one protocol',

    'canvas.attach.title': 'Connect to {protocol} line',
    'canvas.attach.text': 'Line {link}. Set the device addresses on this line.',
    'canvas.attach.optional': 'default',
    'canvas.attach.connect': 'Connect',

    'canvas.props.detached': 'The device is not connected to the PC and is not polled. Draw a wire from a protocol port on the PC.',
}
