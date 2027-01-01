// Самопроверка обновления zip-сборки: node electron/__checks__/updater.check.cjs
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const {
    parseVersion,
    isNewer,
    pickUpdate,
    signedMessage,
    verifySignature,
    fetchSignature,
    downloadVerified,
    powershellArgs,
    SWAP_PS,
} = require('../updater.cjs')

assert.deepEqual(parseVersion('v0.0.12'), [0, 0, 12])
assert.deepEqual(parseVersion('1.2.3'), [1, 2, 3])
assert.equal(parseVersion('v1.2'), null)
assert.equal(parseVersion('v1.2.3-beta'), null)
assert.equal(isNewer([0, 0, 10], [0, 0, 9]), true)
assert.equal(isNewer([0, 1, 0], [0, 0, 99]), true)
assert.equal(isNewer([0, 0, 2], [0, 0, 2]), false)

const asset = (name, extra = {}) => ({
    name,
    size: 100,
    browser_download_url: `https://github.com/x/releases/download/${name}`,
    ...extra,
})
const zip = (v, extra) => asset(`FieldForge-${v}-win-x64.zip`, extra)
const sig = (v, extra) => asset(`FieldForge-${v}-win-x64.zip.sig`, extra)
const releases = [
    { tag_name: 'v0.0.5', draft: true, assets: [zip('0.0.5')] }, // черновик
    { tag_name: 'v0.0.4', assets: [{ ...zip('0.0.4'), name: 'notes.txt' }] }, // нет zip
    { tag_name: 'v0.0.3', prerelease: true, assets: [zip('0.0.3'), sig('0.0.3')] }, // пре-релиз — годится
    { tag_name: 'nightly', assets: [zip('9.9.9')] }, // не версия
    { tag_name: 'v0.0.2', assets: [zip('0.0.2')] },
    { tag_name: 'v0.0.6', assets: [zip('0.0.6', { browser_download_url: 'http://evil/x.zip' })] }, // не https
    { tag_name: 'v0.0.7', assets: [zip('0.0.2')] }, // zip другой версии под новым тегом
]
assert.deepEqual(pickUpdate(releases, '0.0.1'), {
    version: '0.0.3',
    name: 'FieldForge-0.0.3-win-x64.zip',
    url: 'https://github.com/x/releases/download/FieldForge-0.0.3-win-x64.zip',
    size: 100,
    sigUrl: 'https://github.com/x/releases/download/FieldForge-0.0.3-win-x64.zip.sig',
})
assert.equal(pickUpdate(releases, '0.0.3'), null)
assert.equal(pickUpdate([{ tag_name: 'v0.0.3', assets: [zip('0.0.3')] }], '0.0.1').sigUrl, null, 'без подписи — sigUrl null')
assert.equal(pickUpdate([{ tag_name: 'v0.0.3', assets: [zip('0.0.3'), sig('0.0.3', { size: 1e6 })] }], '0.0.1').sigUrl, null)
assert.equal(pickUpdate({ message: 'API rate limit exceeded' }, '0.0.1'), null)

// Подпись: тот архив, тот размер, тот sha256 — и ключ выпуска
{
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519')
    const update = { name: 'FieldForge-0.0.3-win-x64.zip', size: 100 }
    const sha256 = 'a'.repeat(64)
    const signed = (s) => ({ ...s, signature: crypto.sign(null, signedMessage(s.file, s.size, s.sha256), privateKey).toString('base64') })
    const good = signed({ file: update.name, size: 100, sha256 })
    assert.equal(verifySignature(good, update, publicKey), `sha256:${sha256}`)
    assert.throws(() => verifySignature({ ...good, size: 101 }, update, publicKey), /подпись/, 'подменён размер')
    assert.throws(() => verifySignature({ ...good, sha256: 'b'.repeat(64) }, update, publicKey), /подпись/, 'подменён sha256')
    assert.throws(() => verifySignature(signed({ file: 'FieldForge-0.0.2-win-x64.zip', size: 100, sha256 }), update, publicKey), /подпись/, 'чужой архив')
    assert.throws(() => verifySignature(good, update), /подпись/, 'не наш ключ')
    assert.throws(() => verifySignature(null, update, publicKey), /подпись/)
}

// Скрипт уходит в PowerShell закодированным: UTF-16LE + base64, без кавычек в аргументах
const args = powershellArgs(SWAP_PS)
assert.equal(Buffer.from(args.at(-1), 'base64').toString('utf16le'), SWAP_PS)
assert.ok(/^[\x00-\x7f]*$/.test(SWAP_PS), 'скрипт замены — только ASCII')

async function main() {
    const body = crypto.randomBytes(256 * 1024)
    const sha256 = crypto.createHash('sha256').update(body).digest('hex')
    const digest = `sha256:${sha256}`
    const keys = crypto.generateKeyPairSync('ed25519')
    const update = { name: 'FieldForge-0.0.3-win-x64.zip', size: body.length }
    const sigJson = JSON.stringify({
        file: update.name,
        size: body.length,
        sha256,
        signature: crypto.sign(null, signedMessage(update.name, body.length, sha256), keys.privateKey).toString('base64'),
    })
    const server = http.createServer((req, res) => {
        if (req.url === '/ok.zip.sig') return res.writeHead(200).end(sigJson)
        if (req.url !== '/ok.zip') return res.writeHead(404).end()
        res.writeHead(200, { 'Content-Length': body.length })
        res.end(body)
    })
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const base = `http://127.0.0.1:${server.address().port}`
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-update-'))
    const file = path.join(dir, 'a.zip')
    try {
        // Как в check(): подпись → sha256 из неё → загрузка со сверкой
        const signedDigest = verifySignature(await fetchSignature(fetch, `${base}/ok.zip.sig`), update, keys.publicKey)
        assert.equal(signedDigest, digest)
        await assert.rejects(fetchSignature(fetch, null), /нет подписи/)
        await assert.rejects(fetchSignature(fetch, `${base}/none.sig`), /HTTP 404/)

        let last = 0
        await downloadVerified(fetch, { url: `${base}/ok.zip`, size: body.length, digest: signedDigest }, file, (p) => (last = p))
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
