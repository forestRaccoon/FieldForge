// Самопроверка разделов профиля (конфигурация, мониторинг, управление): npx tsx core/models/__checks__/sections.check.ts
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { parseProfileDocument } from '@core/models'

const base = JSON.parse(fs.readFileSync('examples/profiles/acme.bx-200@1.0.0.json', 'utf-8'))
const [first, ...rest] = base.configuration.parameters

// Старый профиль: параметры связи в разделе communication — переходят в конфигурацию вместе с группой
const legacy = parseProfileDocument({
    ...base,
    configuration: { ...base.configuration, parameters: rest },
    communication: { groups: [{ id: 'comm', name: { ru: 'Связь', en: 'Comm' } }, base.configuration.groups[0]], parameters: [first] },
})
assert.ok(legacy.ok, JSON.stringify(!legacy.ok && legacy.issues))
assert.ok(!('communication' in legacy.profile))
assert.equal(legacy.profile.configuration.parameters.at(-1)?.key, first.key)
assert.deepEqual(
    legacy.profile.configuration.groups.map((g) => g.id),
    [...base.configuration.groups.map((g: { id: string }) => g.id), 'comm'],
    'группа с тем же id не дублируется'
)

// Управление: регистры записываются, только чтение — ошибка
const control = (access: string) =>
    parseProfileDocument({
        ...base,
        configuration: { ...base.configuration, parameters: rest },
        control: { groups: [base.configuration.groups[0]], parameters: [{ ...first, access }] },
    })
assert.ok(control('rw').ok)
assert.ok(control('w').ok)
const readOnly = control('r')
assert.ok(!readOnly.ok && readOnly.issues.some((i) => /control/.test(i.message)))

console.log('sections: ok')
