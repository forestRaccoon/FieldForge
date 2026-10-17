import os from 'node:os'
import path from 'node:path'

/** Та же папка данных, что в core/config/paths.ts. */
export function dataDir(mode) {
    if (process.env.DATA_DIR) return path.resolve(process.env.DATA_DIR)
    if (mode === 'dev') return path.join(process.cwd(), 'data')
    if (process.platform === 'win32') {
        return path.join(process.env.APPDATA ?? path.join(os.homedir(), 'AppData', 'Roaming'), 'field-forge')
    }
    if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', 'field-forge')
    return path.join(os.homedir(), '.config', 'field-forge')
}
