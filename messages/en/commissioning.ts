import type { Translations } from '../types'
import type { commissioningRu } from '../ru/commissioning'

export const commissioningEn: Translations<typeof commissioningRu> = {
    'commissioning.title': 'Quick start',
    'commissioning.menu': 'Quick start…',
    'commissioning.button': 'Quick start',
    'commissioning.reading': 'Reading parameters from the drive…',
    'commissioning.offline':
        'No connection to the drive: values are not read. You can fill in the steps now and write them once connected.',
    'commissioning.presets': 'Presets:',
    'commissioning.empty': 'This step has no parameters for the current protocol.',
    'commissioning.back': 'Back',
    'commissioning.next': 'Next',
    'commissioning.toSummary': 'To summary',
    'commissioning.stepOf': 'Step {n} of {total}',
    'commissioning.done': 'Done',
    'commissioning.write': 'Write ({count})',
    'commissioning.summary': 'Summary',
    'commissioning.summaryHint':
        'What you entered is written as is. Skipped fields get the profile default: untick to keep the drive value. Communication parameters are not changed unless edited.',
    'commissioning.writtenHint':
        'Written. Save the setup as a template to apply it to identical drives.',
    'commissioning.col.parameter': 'Parameter',
    'commissioning.col.device': 'On drive',
    'commissioning.col.write': 'To write',
    'commissioning.col.source': 'Source',
    'commissioning.kind.edited': 'Entered',
    'commissioning.kind.default': 'Default',
    'commissioning.kind.same': 'Already default',
    'commissioning.kind.keep': 'Unchanged',
    'commissioning.reason.connection': 'Communication parameter — unchanged',
    'commissioning.reason.noDefault': 'No default value',
    'commissioning.reason.variant': 'Default depends on the model',
    'commissioning.field.default': 'Default: {value}',
    'commissioning.field.variant': 'Default depends on the model — identify the drive',
    'commissioning.field.connection': 'Communication parameter: unchanged unless edited',

    'commissioning.step.prepare': 'Preparation',
    'commissioning.step.motor': 'Motor',
    'commissioning.step.autotune': 'Autotuning',
    'commissioning.step.commands': 'Run commands',
    'commissioning.step.reference': 'Frequency reference',
    'commissioning.step.limits': 'Range and ramps',
    'commissioning.step.io': 'Inputs and outputs',
    'commissioning.step.protection': 'Protection',
    'commissioning.step.communication': 'Communication',
    'commissioning.hint.prepare': 'Control mode and general drive settings.',
    'commissioning.hint.motor':
        'Motor nameplate data. Voltage and current for the connection actually used (star or delta).',
    'commissioning.hint.autotune':
        'The drive measures the motor. For rotating autotuning, decouple the motor from the load. Starting autotuning is a run command executed on the drive.',
    'commissioning.hint.commands': 'Where the drive takes run and stop commands from: keypad, terminals or network.',
    'commissioning.hint.reference': 'Where the frequency reference comes from and how the analog input is scaled.',
    'commissioning.hint.limits': 'Frequency limits, acceleration and deceleration times, stop mode.',
    'commissioning.hint.io': 'Digital input, relay and analog output functions.',
    'commissioning.hint.protection': 'Motor protection, reaction to signal and communication loss, auto restart.',
    'commissioning.hint.communication':
        'Address and baud rate. After writing, communication uses the new settings — the app offers to switch the port.',

    'commissioning.check.powerHigh':
        'Power {power} kW exceeds the electrical power from the nameplate ({formula} = {electric} kW). Check power, voltage and current.',
    'commissioning.check.powerLow':
        'Power {power} kW is much lower than {formula} = {electric} kW. The current may be for another connection (delta instead of star).',
    'commissioning.check.syncSpeed':
        'Speed {speed} rpm equals the synchronous speed. For an induction motor enter the rated speed from the nameplate — it is lower by the slip (e.g. 1450 instead of 1500).',
    'commissioning.check.slip':
        'Speed {speed} rpm does not look like a rated speed for {frequency} Hz (slip {slip} %). Check frequency and speed.',
    'commissioning.check.driveCurrent': 'Motor current {motor} A exceeds the drive rated current {drive} A.',
}
