import type { Translations } from '@/messages/types'
import type { workspaceRu } from '@/messages/ru/workspace'

export const workspaceEn: Translations<typeof workspaceRu> = {
    'shell.unsaved': 'Unsaved changes',
    'shell.openProjects': 'Open projects',
    'shell.project.background': 'in background, disconnected',
    'shell.project.lines': 'lines {connected}/{total}',
    'shell.project.devices': 'online {online}/{total}',
    'shell.project.newWindow': 'Open in new window',
    'shell.project.close': 'Close project',
    'shell.language': 'Language',
    'shell.theme.dark': 'Dark theme — switch to light',
    'shell.theme.light': 'Light theme — switch to dark',
    'shell.theme.system': 'System theme — switch',

    'interface.notConfigured': 'not configured',
    'interface.virtual': 'virtual',

    'link.field.baudRate': 'Baud rate',
    'link.field.bitrate': 'CAN bitrate',
    'link.field.dataBits': 'Data bits',
    'link.field.stopBits': 'Stop bits',
    'link.field.parity': 'Parity',

    'connection.connectShort': 'Connect',
    'connection.disconnectShort': 'Disconnect',
    'connection.offHint': 'Equipment is disconnected: polling and writing are unavailable',

    'project.export.unsavedTitle': 'Project is not saved',
    'project.export.unsavedText': 'The file will contain the last saved version. Save changes before exporting?',
    'project.export.saveAndExport': 'Save and export',
    'project.export.asIs': 'Without saving',
    'project.missingProfiles.action': 'Open catalog',
    'project.renameHint': 'Click to rename',

    'tree.editsBadge': 'Not written to device: {count}',
    'tree.scanDisabled': 'Connect the equipment to start scanning',
}