// Самопроверка обновления zip-сборки: node electron/__checks__/updater.check.cjs
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const { parseVersion, isNewer, pickUpdate, downloadVerified, powershellArgs, SWAP_PS } = require('../updater.cjs')

assert.deepEqual(parseVersion('v0.0.12'), [0, 0, 12])
assert.deepEqual(parseVersion('1.2.3'), [1, 2, 3])
assert.equal(parseVersion('v1.2'), null)
assert.equal(parseVersion('v1.2.3-beta'), null)
assert.equal(isNewer([0, 0, 10], [0, 0, 9]), true)
assert.equal(isNewer([0, 1, 0], [0, 0, 99]), true)
assert.equal(isNewer([0, 0, 2], [0, 0, 2]), false)

const zip = (v, extra = {}) => ({
    name: `FieldForge-${v}-win-x64.zip`,
    size: 100,
    digest: 'sha256:ab',
    browser_download_url: `https://github.com/x/releases/download/v${v}/FieldForge-${v}-win-x64.zip`,
    ...extra,
})
const releases = [
    { tag_name: 'v0.0.5', draft: true, assets: [zip('0.0.5')] }, // черновик
    { tag_name: 'v0.0.4', assets: [{ ...zip('0.0.4'), name: 'notes.txt' }] }, // нет zip
    { tag_name: 'v0.0.3', prerelease: true, assets: [zip('0.0.3')] }, // пре-релиз — годится
    { tag_name: 'nightly', assets: [zip('9.9.9')] }, // не версия
    { tag_name: 'v0.0.2', assets: [zip('0.0.2')] },
    { tag_name: 'v0.0.6', assets: [zip('0.0.6', { browser_download_url: 'http://evil/x.zip' })] }, // не https
]
assert.deepEqual(pickUpdate(releases, '0.0.1'), {
    version: '0.0.3',
    url: 'https://github.com/x/releases/download/v0.0.3/FieldForge-0.0.3-win-x64.zip',
    size: 100,
    digest: 'sha256:ab',
})
assert.equal(pickUpdate(releases, '0.0.3'), null)
assert.equal(pickUpdate({ message: 'API rate limit exceeded' }, '0.0.1'), null)

// Скрипт уходит в PowerShell закодированным: UTF-16LE + base64, без кавычек в аргументах
const args = powershellArgs(SWAP_PS)
assert.equal(Buffer.from(args.at(-1), 'base64').toString('utf16le'), SWAP_PS)
assert.ok(/^[\x00-\x7f]*$/.test(SWAP_PS), 'скрипт замены — только ASCII')

async function main() {
    const body = crypto.randomBytes(256 * 1024)
    const digest = `sha256:${crypto.createHash('sha256').update(body).digest('hex')}`
    const server = http.createServer((req, res) => {
        if (req.url !== '/ok.zip') return res.writeHead(404).end()
        res.writeHead(200, { 'Content-Length': body.length })
        res.end(body)
    })
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const base = `http://127.0.0.1:${server.address().port}`
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-update-'))
    const file = path.join(dir, 'a.zip')
    try {
        let last = 0
        await downloadVerified(fetch, { url: `${base}/ok.zip`, size: body.length, digest }, file, (p) => (last = p))
        assert.equal(last, 1)
        assert.ok(fs.readFileSync(file).equals(body))

        await assert.rejects(downloadVerified(fetch, { url: `${base}/ok.zip`, size: body.length, digest: 'sha256:00' }, file, () => 0), /контрольная сумма/)
        await assert.rejects(downloadVerified(fetch, { url: `${base}/ok.zip`, size: body.length + 1, digest }, file, () => 0), /получено/)
        await assert.rejects(downloadVerified(fetch, { url: `${base}/none.zip`, size: 1, digest }, file, () => 0), /HTTP 404/)
    } finally {
        server.close()
        fs.rmSync(dir, { recursive: true, force: true })
    }
    console.log('updater: ok')
}

main().catch((e) => {
    console.error(e)
    process.exit(1)
})
