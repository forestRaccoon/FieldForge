import type { Translations } from '../types'
import type { deviceToolsRu } from '../ru/deviceTools'

export const deviceToolsEn: Translations<typeof deviceToolsRu> = {
    'device.neverSeen': 'No response yet',

    'copy.title': 'Copy settings from another device',
    'copy.text':
        'Configuration parameters that differ on the selected device become edits of this one (yellow cells). Nothing is written to the drive — review the edits and press “Write”.',
    'copy.profile': 'Profile',
    'copy.source': 'Copy from device',
    'copy.noSources': 'The project has no other devices with this profile',
    'copy.hint': 'Project devices with the same profile. Unread values are taken as defaults.',
    'copy.summary': 'Parameters that differ: {count}',
    'copy.col.source': 'Source',
    'copy.apply': 'Copy ({count})',
    'copy.done': 'Parameters copied: {count}. Write them with “Write”.',
    'copy.nothing': 'Configuration matches — nothing to copy',
    'copy.button': 'Copy settings from…',
}