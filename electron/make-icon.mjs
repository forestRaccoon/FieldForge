// Иконка Windows из app/icon.svg: node electron/make-icon.mjs → electron/icon.ico (exe и окно приложения).
// ICO из PNG-кадров (Windows Vista и новее): все размеры, которые показывают проводник, панель задач и заголовок окна.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const dir = path.dirname(fileURLToPath(import.meta.url))
const svg = fs.readFileSync(path.join(dir, '..', 'app', 'icon.svg'))
const SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256]

const frames = await Promise.all(SIZES.map((size) => sharp(svg, { density: 72 * (size / 32) * 4 }).resize(size, size).png().toBuffer()))

const header = Buffer.alloc(6 + 16 * frames.length)
header.writeUInt16LE(0, 0) // reserved
header.writeUInt16LE(1, 2) // тип: иконка
header.writeUInt16LE(frames.length, 4)
let offset = header.length
frames.forEach((png, i) => {
    const e = 6 + 16 * i
    const size = SIZES[i]
    header.writeUInt8(size === 256 ? 0 : size, e) // 0 означает 256
    header.writeUInt8(size === 256 ? 0 : size, e + 1)
    header.writeUInt8(0, e + 2) // палитра
    header.writeUInt8(0, e + 3)
    header.writeUInt16LE(1, e + 4) // плоскости
    header.writeUInt16LE(32, e + 6) // бит на пиксель
    header.writeUInt32LE(png.length, e + 8)
    header.writeUInt32LE(offset, e + 12)
    offset += png.length
})

const out = path.join(dir, 'icon.ico')
fs.writeFileSync(out, Buffer.concat([header, ...frames]))
console.log(`${out}: ${SIZES.join(', ')} px`)
