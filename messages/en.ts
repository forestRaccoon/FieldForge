import type { TranslationKey } from './ru'

export const en: Record<TranslationKey, string> = {
    // =============================================================================
    // Common
    // =============================================================================
    'app.name': 'FieldForge',
    'app.loading': 'Loading...',
    'common.save': 'Save',
    'common.cancel': 'Cancel',
    'common.delete': 'Delete',
    'common.confirm': 'Confirm',
    'common.close': 'Close',
    'common.back': 'Back',
    'common.yes': 'Yes',
    'common.no': 'No',
    'common.error': 'Error',
    'common.success': 'Success',
    'common.refresh': 'Refresh',
    'common.change': 'Change',
    'common.assign': 'Assign',
    'common.retry': 'Try again',
    'common.loading': 'Loading...',

    // =============================================================================
    // Projects list
    // =============================================================================
    'projects.title': 'Projects',
    'projects.empty': 'No projects yet',
    'projects.new': 'New project',
    'projects.open': 'Open',
    'projects.delete.confirm': 'Delete project "{name}"?',

    // =============================================================================
    // Project
    // =============================================================================
    'project.name': 'Project name',
    'project.connection': 'Connection',
    'project.save': 'Save project',
    'project.saving': 'Saving...',
    'project.unsavedChanges': 'You have unsaved changes',
    'project.list': 'Back to projects',
    'project.created': 'Project "{name}" created',
    'project.deleted': 'Project "{name}" deleted',
    'project.saved': 'Project saved',
    'project.devicesEmpty': 'No devices',
    'project.disabledDevices': 'Disabled',
    'project.scan.rtu': 'Scan bus',
    'project.scan.tcp': 'Scan network',
    'project.savedButReconnectFailed':
        'Project saved, but failed to reconnect. Please reconnect manually.',

    // =============================================================================
    // New project
    // =============================================================================
    'newProject.title': 'New project',
    'newProject.description': 'Enter project name and configure connection to equipment',
    'newProject.namePlaceholder': 'Pump station, unit 1',
    'newProject.connectionType': 'Connection type',
    'newProject.connectionType.rtu': 'RTU (COM port)',
    'newProject.connectionType.tcp': 'TCP (network)',
    'newProject.comPort': 'COM port',
    'newProject.noComPorts': 'No COM ports found',
    'newProject.noInterfaces': 'No network interfaces found',
    'newProject.baudRate': 'Baud rate',
    'newProject.baudRate.unit': '{rate} baud',
    'newProject.networkInterface': 'Network interface',
    'newProject.create': 'Create',
    'newProject.creating': 'Creating...',
    'newProject.nameRequired': 'Enter project name',
    'newProject.loadInterfacesError': 'Failed to load ports and interfaces',
    'newProject.createError': 'Create error',

    // =============================================================================
    // Catalog
    // =============================================================================
    'catalog.title': 'Device catalog',
    'catalog.empty': 'No profiles loaded',
    'catalog.import': 'Import',
    'catalog.export': 'Export',
    'catalog.delete.confirm': 'Delete profile "{key}"?',
    'catalog.version.one': 'version',
    'catalog.version.few': 'versions',
    'catalog.version.many': 'versions',
    'catalog.loadError': 'Failed to load profile',

    // =============================================================================
    // Import profile
    // =============================================================================
    'import.title': 'Import profile',
    'import.description': 'Choose JSON file or paste content manually',
    'import.chooseFile': 'Choose file',
    'import.or': 'or',
    'import.pastePlaceholder': 'Paste profile JSON here...',
    'import.continue': 'Continue',
    'import.ready': 'ready to import',
    'import.importing': 'Importing...',
    'import.exists': 'Profile already exists',
    'import.cantImport': 'Profile cannot be imported due to conflicts',
    'import.overwrite': 'Overwrite',
    'import.import': 'Import',
    'import.back': 'Back',
    'import.pasteError': 'Paste profile JSON',
    'import.readError': 'Failed to read file',
    'import.imported': 'Profile {key} imported',
    'import.overwritten': 'Profile {key} overwritten',

    // =============================================================================
    // Settings
    // =============================================================================
    'settings.title': 'Settings',
    'settings.language': 'Interface language',
    'settings.about': 'About',
    'settings.version': 'Version {version}',
    'settings.description': 'Modbus device configurator',
    'settings.profiles': 'Device profiles',
    'settings.profilesHint': 'Profile catalog. Export for backup or migration. Import adds new files and overwrites existing ones.',
    'settings.exportProfiles': 'Export profiles',
    'settings.importProfiles': 'Import profiles',
    'settings.projects': 'Projects',
    'settings.projectsHint': 'Your projects. Export for backup or migration. Import adds new files and overwrites existing ones.',
    'settings.exportProjects': 'Export projects',
    'settings.importProjects': 'Import projects',
    'settings.importProfilesResult': 'Profiles imported: +{added}, overwritten {overwritten}',
    'settings.importProjectsResult': 'Projects imported: +{added}, overwritten {overwritten}',
    // =============================================================================
    // Environment
    // =============================================================================
    'environment.title': 'Connection settings',
    'environment.rtuHint': 'COM port settings for devices on the bus',
    'environment.tcpHint': 'Network settings for scanning',
    'environment.port': 'COM port',
    'environment.baudRate': 'Baud rate',
    'environment.baudRate.unit': '{rate} baud',
    'environment.dataBits': 'Data bits',
    'environment.parity': 'Parity',
    'environment.parity.none': 'None',
    'environment.parity.even': 'Even',
    'environment.parity.odd': 'Odd',
    'environment.stopBits': 'Stop bits',
    'environment.timeout': 'Timeout, ms',
    'environment.retries': 'Retries',
    'environment.interFrameDelay': 'Inter-frame delay, ms',
    'environment.interFrameDelayHint': 'Extra pause between requests. Leave 0 if unsure.',
    'environment.interface': 'Network interface',
    'environment.network': 'Subnet',
    'environment.networkHint': 'CIDR format. Scan will cover all addresses in the subnet.',
    'environment.modbusPort': 'Modbus port',
    'environment.unitId': 'Unit ID',
    'environment.concurrency': 'Concurrent IPs',
    'environment.updated': 'Environment settings updated. Don\'t forget to save the project.',
    'environment.workTimeout': 'Read/write timeout, ms',
    'environment.workTimeoutHint': 'How long to wait for a device response during normal work. 1000 ms is the working default.',
    'environment.scanSection': 'Scanning',
    'environment.scanTimeout': 'Scan timeout, ms',
    'environment.scanConcurrency': 'Concurrent IPs',
    'environment.scanHint': 'Timeout — how long to wait for a Modbus response from each IP. Concurrent IPs — how many addresses to check at once. For virtual machines increase the timeout and reduce concurrency.',
    'environment.maxReadRegisters': 'Max registers per request',
    'environment.maxReadRegistersHint':
        'Modbus standard allows up to 125 registers, but many devices (especially VFDs) return only 5–16. Reduce this value if parameters fail to read.',

    // =============================================================================
    // Interfaces
    // =============================================================================
    'interface.notConfigured': 'not configured',
    'interface.virtual': 'virtual',

    // =============================================================================
    // Connection
    // =============================================================================
    'connection.connect': 'Connect',
    'connection.disconnect': 'Disconnect',
    'connection.changeSettings': 'Change connection settings',
    'connection.established': 'Connection established',
    'connection.closed': 'Connection closed',
    'connection.failed': 'Failed to connect to equipment',
    'connection.connecting': 'Connecting...',
    // =============================================================================
    // Device
    // =============================================================================
    'device.read': 'Read',
    'device.write': 'Write',
    'device.readAll': 'Read all',
    'device.writeChanges': 'Write changes ({count})',
    'device.unknown': 'Unknown',
    'device.assignProfile': 'Assign profile',
    'device.properties': 'Properties',
    'device.delete.confirm': 'Delete device "{name}"?',
    'device.enabled': 'Enabled',
    'device.address': 'Address',
    'device.profileNotAssigned': 'Profile not assigned',
    'device.changeProfile': 'Change profile',
    'device.byteOrder': 'Byte order',
    'device.deleteDevice': 'Delete device',
    'device.notIdentified': 'Device not identified',
    'device.assignProfileHint': 'Assign profile in the panel on the right',
    'device.selectHint': 'Select a device on the left',
    'device.profileNotFound': 'Profile not found in catalog',
    'device.addedCount': 'Devices added: {count}',
    'device.noNewDevices': 'No new devices found',
    'device.addToProject': 'Add to project ({count})',
    'device.readError': 'Read error',
    'device.writeError': 'Write error',
    'device.loadError': 'Failed to load project',
    'device.saveError': 'Save error',
    'device.identify': 'Identify',
    'device.identified': 'Identified: {name}',
    'device.identifyFailed': 'Failed to identify device',
    'device.image': 'Image',
    'device.imageUpload': 'Upload image',
    'device.imageReplace': 'Replace image',
    'device.imageDelete': 'Delete image',
    'device.imageDeleteConfirm': 'Delete device image?',
    'device.imageUploaded': 'Image uploaded',
    'device.imageDeleted': 'Image deleted',
    'device.imageHint': 'PNG, JPG, SVG, WebP, or GIF. Maximum 1 MB.',
    'device.versions': 'Versions',
    // =============================================================================
    // Parameters
    // =============================================================================
    'parameter.configuration': 'Configuration',
    'parameter.monitoring': 'Monitoring',
    'parameter.communication': 'Communication',
    'parameter.default': 'Default value',
    'parameter.notRead': 'Not read',
    'parameter.modified': 'Modified',
    'parameter.cancelEdit': 'Cancel edit',
    'parameter.apply': 'Apply',
    'parameter.cancel': 'Cancel',
    'parameter.cancelAll': 'Cancel all changes',
    'parameter.min': 'Minimum: {value}',
    'parameter.max': 'Maximum: {value}',
    'parameter.shortModified': '{count} mod.',
    'parameter.searchPlaceholder': 'Search by name, key, or address...',
    'parameter.clearSearch': 'Clear search',
    'parameter.searchResults': 'Found: {count}',
    'parameter.nothingFound': 'Nothing found',
    'parameter.toggleAddressFormat': 'Toggle address format (DEC/HEX)',
    // =============================================================================
    // Profile
    // =============================================================================
    'profile.assign': 'Assign profile',
    'profile.search': 'Search by vendor, model, or code',
    'profile.catalogEmpty': 'Catalog is empty. Import profiles in the Catalog section.',
    'profile.nothingFound': 'Nothing found',
    'profile.assigned': 'Profile assigned: {name}',
    'profile.notLoaded': 'Profile not loaded',

    // =============================================================================
    // Byte order
    // =============================================================================
    'byteOrder.title': 'Byte order',
    'byteOrder.hint': 'Order of interpreting 32-bit values (real, int32, uint32). For 16-bit values only byte swap applies.',
    'byteOrder.swapBytes': 'Swap bytes within register',
    'byteOrder.swapWords': 'Swap registers',
    'byteOrder.current': 'Current format:',

    // =============================================================================
    // Scanning
    // =============================================================================
    'scan.title': 'Scanning',
    'scan.starting': 'Starting...',
    'scan.progress': 'Scanned {scanned} of {total}',
    'scan.found': 'Found: {count}',
    'scan.foundDevice': 'Found: {name} ({address})',
    'scan.cancel': 'Cancel',
    'scan.done': 'Done',
    'scan.cancelled': 'Cancelled',
    'scan.connectionLost': 'Connection lost',
    'scan.startError': 'Start error',
    'scan.nothingFound': 'No devices found',

    // =============================================================================
    // Digits
    // =============================================================================
    'digits.description': 'Each digit is configured separately. Resulting value:',
    'digits.position': 'digit {position} (×10^{power})',

    // =============================================================================
    // Errors
    // =============================================================================
    'error.connection': 'Connection error',
    'error.sessionNotOpen': 'Project not open',
    'error.timeout': 'Response timeout',
    'error.profileNotFound': 'Profile not found',
    'error.missingProfiles': 'Missing profiles in catalog: {list}',
    'error.readError': 'Data read error',
    'error.writeError': 'Data write error',
    'error.invalidResponse': 'Server returned invalid response',
    'error.unknown': 'Unknown error',
    'error.deviceSession':
        'Failed to open device session. Reopen the project or reconnect.',
    'error.deviceNotIdentified':
        'Device is not identified. Assign a profile.',

    // =============================================================================
    // Toasts
    // =============================================================================
    'toast.readWithErrors': 'Read with errors: {count} parameters did not respond',
    'toast.writtenCount': 'Parameters written: {count}',
    'toast.writeFailed': 'Failed to write: {list}',

    'device.name': 'Name',
    'device.profile': 'Profile',

    // Project import/export
    'projects.import': 'Import',
    'projects.importing': 'Importing...',
    'project.export': 'Export',
    'project.exportHint': 'Download project with all used profiles',
    'project.imported': 'Project "{name}" imported (profiles: {count})',
    'project.importError': 'Project import error',

    'catalog.modelsCount': 'models',
    'catalog.versionsCount': 'versions',
    'catalog.backToVendors': 'Back to vendors',
    'catalog.deleted': 'Profile {key} deleted',
    'catalog.exported': 'Profile exported',

    // Vendor
    'vendor.editTitle': 'Edit vendor',
    'vendor.name': 'Vendor name',
    'vendor.nameRequired': 'Enter vendor name',
    'vendor.descriptionRu': 'Description (Russian)',
    'vendor.descriptionEn': 'Description (English)',
    'vendor.descriptionPlaceholder': 'Short description of the manufacturer',
    'vendor.website': 'Website',
    'vendor.icon': 'Logo',
    'vendor.iconUpload': 'Upload logo',
    'vendor.iconReplace': 'Replace logo',
    'vendor.iconDelete': 'Delete logo',
    'vendor.iconDeleteConfirm': 'Delete vendor logo?',
    'vendor.iconHint': 'PNG, JPG, SVG, WebP, or GIF. Maximum 1 MB.',
    'vendor.iconUploaded': 'Logo uploaded',
    'vendor.iconDeleted': 'Logo deleted',
    'vendor.saved': 'Vendor information saved',
    'vendor.delete': 'Delete vendor',
    'vendor.deleteConfirm':
        'Delete vendor "{name}" with all profiles ({count})?\n\nThis action is irreversible. All device profiles of this vendor will be deleted.',
    'vendor.deleted': 'Vendor "{name}" deleted ({count} profiles)',
}