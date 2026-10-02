import type { Translations } from '../types'
import type { deviceToolsRu } from '../ru/deviceTools'

export const deviceToolsEn: Translations<typeof deviceToolsRu> = {
    'device.neverSeen': 'No response yet',

    'copy.title': 'Apply settings from another device',
    'copy.text':
        'Values from the selected device become unwritten changes of this one. Nothing is sent to the device — you can review and write them manually.',
    'copy.profile': 'Profile',
    'copy.source': 'Take settings from',
    'copy.values': 'Values: {have} of {total}',
    'copy.noSources': 'The project has no other devices with this profile',
    'copy.apply': 'Transfer',
    'copy.hint': 'Only Configuration parameters are copied. Addresses match because the profile is shared.',
    'copy.done': 'Parameters transferred: {transferred}',
    'copy.same': 'Already equal: {same}',
    'copy.missing': 'Missing at source: {missing}',
    'copy.result': 'Transferred {transferred} · equal {same} · missing {missing}',
    'copy.nothing': 'The source has no values to transfer',
    'copy.button': 'Another device settings',
}