// Самопроверка пароля доступа из сети: npx tsx core/system/__checks__/password.check.ts
import assert from 'node:assert/strict'
import { passwordProblem } from '@core/models'
import { hashPassword } from '@core/system/settings'
// @ts-expect-error — JS-модуль сервера без типов
import { verifyPassword } from '../../../scripts/auth.mjs'

async function main() {
    // Правила: 6–18 символов, латиница, цифры, знаки ASCII; хотя бы одна цифра и один знак
    assert.equal(passwordProblem(''), 'empty')
    assert.equal(passwordProblem('abcdef'), 'digit')
    assert.equal(passwordProblem('abc123'), 'symbol')
    assert.equal(passwordProblem('abc 1!'), 'chars')
    assert.equal(passwordProblem('пароль1!'), 'chars')
    assert.equal(passwordProblem(`a1!${'x'.repeat(16)}`), 'length')
    assert.equal(passwordProblem(`a1!${'x'.repeat(15)}`), null)
    assert.equal(passwordProblem('ab1!x'), 'short')
    assert.equal(passwordProblem('ab1!xy'), null)
    assert.equal(passwordProblem('Pump-42'), null)

    // Хеш, который пишет приложение, проверяет scripts/server.mjs
    const hash = await hashPassword('Pump-42')
    assert.match(hash, /^scrypt:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$/)
    assert.notEqual(hash, await hashPassword('Pump-42'), 'соль у каждого хеша своя')
    assert.equal(await verifyPassword('Pump-42', hash), true)
    assert.equal(await verifyPassword('Pump-43', hash), false)
    assert.equal(await verifyPassword('Pump-42', 'garbage'), false)
    console.log('password: ok')
}

main().catch((e) => {
    console.error(e)
    process.exit(1)
})
