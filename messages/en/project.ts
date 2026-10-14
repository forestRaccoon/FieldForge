import type { Translations } from '../types'
import type { projectRu } from '../ru/project'

export const projectEn: Translations<typeof projectRu> = {
    'project.back': 'Back to projects',
    'project.save': 'Save',
    'project.saveHint': 'Save project (Ctrl+S)',
    'project.saving': 'Saving…',
    'project.saved': 'Project saved',
    'project.unsaved': 'Unsaved changes',
    'project.allSaved': 'All changes saved',
    'project.export': 'Export',
    'home.cover.change': 'Change photo',
    'home.cover.remove': 'Remove photo',
    'project.close': 'Close project',
    'project.close.hint': 'Close the project and disconnect all lines',
    'project.close.unsavedTitle': 'Unsaved changes',
    'project.close.unsavedText': 'Save the project before closing? Edits not written to devices will be lost.',
    'project.close.saveAndClose': 'Save and close',
    'project.close.discard': 'Close without saving',
    'project.exportHint': 'Download the project with all used profiles',
    'project.rename': 'Rename project',
    'project.loading': 'Opening project…',
    'project.loadFailed': 'Failed to open the project',
    'project.closed': 'The project was closed',
    'project.replaced': 'Another project was opened in a different tab. Work with this project is paused.',
    'project.reopen': 'Reopen',
    'project.missingProfiles': 'Profiles missing from the catalog: {list}. Devices using them are unavailable until the profiles are imported.',

    'project.linkPatch.title': 'Bus settings changed',
    'project.linkPatch.text':
        'New communication settings were written to the device ({changes}). Update the project connection settings? Many devices apply them only after a power cycle.',
    'project.linkPatch.apply': 'Update connection',
    'project.linkPatch.discard': 'Keep as is',
    'project.linkPatch.applied': 'Connection settings updated',

    'project.leave.title': 'Unsaved changes',
    'project.leave.text': 'Save the project before leaving?',
    'project.leave.edits_one': '{count} change has not been written to devices.',
    'project.leave.edits_other': '{count} changes have not been written to devices.',

    'tree.title': 'Devices',
    'tree.empty': 'No devices in the project yet',
    'tree.emptyHint': 'Find devices with a scan or add them manually',
    'tree.disabled': 'Disabled',
    'tree.filter': 'Filter devices',
    'tree.noMatches': 'No matches',
    'tree.scan': 'Scan',
    'tree.add': 'Add manually',

    'env.title': 'Connection',
    'env.scanning': 'Scanning…',
}