import type { Translations } from '@/messages/types'
import type { deviceToolsRu } from '@/messages/ru/deviceTools'

export const deviceToolsEn: Translations<typeof deviceToolsRu> = {
    'device.neverSeen': 'No response yet',

    'copy.title': 'Compare with another device',
    'copy.text':
        'Only configuration differences are shown. Checked ones become edits of this device (yellow cells), unchecked keep its own value. Nothing is written to the drive: review the edits and press “Write”.',
    'copy.profile': 'Profile',
    'copy.source': 'Compare with device',
    'copy.noSources': 'The project has no other devices with this profile',
    'copy.hint': 'Project devices with the same profile. Unread values are taken as defaults.',
    'copy.summary': 'Parameters that differ: {count}',
    'copy.col.source': 'Source',
    'copy.apply': 'Take over ({count})',
    'copy.done': 'Parameters taken over: {count}. Write them with “Write”.',
    'copy.nothing': 'Configuration matches — nothing to take over',
    'copy.button': 'Compare with device…',
    'diff.take': 'Take over',
    'diff.takeOne': 'Take over: {name}',
}