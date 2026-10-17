// Самопроверка запросов записи Modbus: npx tsx core/protocols/modbus/__checks__/pdu.check.ts
import assert from 'node:assert/strict'
import { checkEcho, checkResponse, writeRegisterRequest, writeRegistersRequest } from '@core/protocols/modbus/pdu'

// 0x10: два регистра по адресу 9613 (0x258D) — значение 32 бит записывается одним запросом
const pdu = writeRegistersRequest(0x258d, [0x0001, 0x86a0])
assert.deepEqual([...pdu], [0x10, 0x25, 0x8d, 0x00, 0x02, 0x04, 0x00, 0x01, 0x86, 0xa0])
// Ответ повторяет адрес и количество
checkEcho(pdu, checkResponse(0x10, new Uint8Array([0x10, 0x25, 0x8d, 0x00, 0x02])))
assert.throws(() => checkEcho(pdu, new Uint8Array([0x10, 0x25, 0x8d, 0x00, 0x01])), /не совпадает/)
// Устройство без 0x10 отвечает исключением «функция не поддерживается»
assert.throws(() => checkResponse(0x10, new Uint8Array([0x90, 0x01])), /функция не поддерживается/)
// 0x06 не изменилась
assert.deepEqual([...writeRegisterRequest(0x0c20, 500)], [0x06, 0x0c, 0x20, 0x01, 0xf4])
console.log('modbus pdu: ok')
