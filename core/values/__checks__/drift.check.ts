// Самопроверка сверки конфигурации с проектом: npx tsx core/values/__checks__/drift.check.ts
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { parseProfileDocument } from '@core/models'
import { diffConfiguration } from '@core/values'

const parsed = parseProfileDocument(JSON.parse(fs.readFileSync('examples/profiles/acme.bx-200@1.0.0.json', 'utf-8')))
assert.ok(parsed.ok)
const profile = parsed.profile

const result = diffConfiguration(
    profile,
    { accel_time: 5 }, // в проекте сохранено отличие от заводского
    {
        motor_rated_current: 10, // = значению по умолчанию → совпадает
        max_frequency: 60, // в проекте не сохранялось → сравнение с заводским 50
        accel_time: 7, // в проекте 5
        decel_time: undefined, // не прочитано
        control_place: 1,
        run_command: 1, // ни в проекте, ни значения по умолчанию — сравнивать не с чем
    }
)
assert.deepEqual(
    result.rows.map((r) => [r.parameter.key, r.project, r.fromDefault, r.device]),
    [
        ['max_frequency', 50, true, 60],
        ['accel_time', 5, false, 7],
    ]
)
assert.equal(result.same, 2)
assert.equal(result.unread, 2, 'decel_time и speed_reference не прочитаны')

console.log('drift: ok')
