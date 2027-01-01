import fs from 'node:fs/promises'
import path from 'node:path'

/**
 * Файл целиком или прежняя версия: пишем во временный и переименовываем поверх.
 * flush — данные на диске до rename: иначе сбой питания или синий экран сразу после сохранения
 * оставит под старым именем файл из нулей, а прежняя версия уже заменена.
 */
export async function writeFileAtomic(filePath: string, data: string | Buffer): Promise<void> {
    await fs.mkdir(path.dirname(filePath), { recursive: true })
    const tmp = `${filePath}.tmp`
    await fs.writeFile(tmp, data, { flush: true })
    await fs.rename(tmp, filePath)
}
