import type { Translations } from '@/messages/types'
import type { tableRu } from '@/messages/ru/table'

export const tableEn: Translations<typeof tableRu> = {
    'cell.writeOne': 'Write this parameter only',
    'cell.textPlaceholder': 'Enter text',
    'cell.hexPlaceholder': 'For example: 0A FF 10',
    'cell.stale': 'Last read failed: {error}',
    'cell.readAt': 'Read at {time}',
    'cell.clickToEdit': 'Click to edit',

    'parameter.autoOn': 'Auto-refresh is on',
    'parameter.searchScope': 'Searching all sections',
    'parameter.readFound': 'Read found',

    'device.enable': 'Enable polling',
    'device.identifyNeedsConnection': 'Connect the equipment to identify the device',
    'device.openCatalog': 'Open catalog',
}