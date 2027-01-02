export const simulationEn = {
    'simulation.name': 'Simulation',
    'simulation.hintOn': 'Check the project without equipment: simulators built from the profiles answer for the devices',
    'simulation.hintOff': 'Turn simulation off and return to the equipment',
    'simulation.on': 'Simulation is on',
    'simulation.onText': 'Simulators answer for the devices. Values written to them do not reach the equipment, the project file or the report.',
    'simulation.off': 'Simulation is off',
    'simulation.offText': 'The program works with the equipment again.',
    'simulation.exit.title': 'Turn simulation off?',
    'simulation.exit.text_one':
        '{count} value was written to the simulators, not to the equipment. Keep it as an unwritten edit to write it later, or return the edits you had before simulation?',
    'simulation.exit.text_other':
        '{count} values were written to the simulators, not to the equipment. Keep them as unwritten edits to write them later, or return the edits you had before simulation?',
    'simulation.exit.keep': 'Keep as unwritten',
    'simulation.exit.restore': 'Return as it was',
    'simulation.reading': 'Simulation: click a value to set the reading',
    'simulation.scan': 'Simulation is on. Turn it off to search for devices on a real line.',
    'simulation.report': 'The report describes real equipment. Turn simulation off to open it.',
} as const
