import path from 'node:path'
import { getProjectsDir } from '@core/config/paths'
import { deleteImageIn, loadImageIn, saveImageIn, type DeviceImageInfo, type SaveImageFile } from '@core/profiles/DeviceImage'

// =============================================================================
// ОБЛОЖКА ПРОЕКТА: data/projects/covers/<projectId>.<ext>
// =============================================================================
//
// По projectId, а не по имени файла: переименование проекта обложку не теряет.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function coversDir(): string {
    return path.join(getProjectsDir(), 'covers')
}

/** projectId из файла проекта не проверен схемой — в путь попадает только UUID. */
function baseOf(projectId: string): string | null {
    return UUID_RE.test(projectId) ? projectId : null
}

export async function loadProjectCover(projectId: string): Promise<DeviceImageInfo | null> {
    const base = baseOf(projectId)
    return base ? loadImageIn(coversDir(), base) : null
}

export async function saveProjectCover(projectId: string, file: SaveImageFile): Promise<DeviceImageInfo> {
    return saveImageIn(coversDir(), baseOf(projectId)!, file)
}

export async function deleteProjectCover(projectId: string): Promise<boolean> {
    const base = baseOf(projectId)
    return base ? deleteImageIn(coversDir(), base) : false
}

export function projectCoverUrl(projectId: string, info: DeviceImageInfo): string {
    return `/api/projects/${projectId}/image?v=${Math.floor(info.mtimeMs)}`
}
