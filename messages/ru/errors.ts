import type { ErrorCode } from '@core/models'

export const errorsRu = {
    // --- коды ошибок сервера ---
    'error.code.bad-request': 'Некорректный запрос',
    'error.code.schema': 'Данные не прошли проверку',
    'error.code.unsupported-format': 'Формат файла не поддерживается',
    'error.code.forbidden': 'Доступ запрещён',
    'error.code.not-found': 'Не найдено',
    'error.code.project-not-found': 'Проект не найден',
    'error.code.profile-not-found': 'Профиль не найден в каталоге',
    'error.code.device-not-found': 'Устройство не найдено',
    'error.code.conflict': 'Операция невозможна в текущем состоянии',
    'error.code.conflict.in-use': 'Профиль используется открытым проектом',
    'error.code.conflict.disabled': 'Устройство отключено в проекте',
    'error.code.conflict.open': 'Проект сейчас открыт — закройте его перед импортом',
    'error.code.conflict.needs-overwrite': 'Нужно подтвердить перезапись',
    'error.code.project-exists': 'Проект с таким именем уже существует',
    'error.code.profile-exists': 'Такой профиль уже есть в каталоге',
    'error.code.profile-conflict': 'Профиль конфликтует с уже установленным',
    'error.code.no-project-open': 'Проект не открыт',
    'error.code.project-mismatch': 'В приложении открыт другой проект',
    'error.code.not-connected': 'Связь с оборудованием отключена',
    'error.code.device-not-identified': 'Устройству не назначен профиль',
    'error.code.scan-in-progress': 'Сканирование уже выполняется',
    'error.code.write-requires-stop': 'Параметр меняется только при остановленном приводе',
    'error.code.write-requires-stop.unknown': 'Состояние привода неизвестно, а параметр меняется только в останове',
    'error.code.value-invalid': 'Недопустимое значение',
    'error.code.write-forbidden': 'Запись запрещена',
    'error.code.write-forbidden.read-only': 'Параметр доступен только для чтения',
    'error.code.write-forbidden.no-address': 'Параметр недоступен по этому протоколу',
    'error.code.link-failed': 'Нет связи с оборудованием',
    'error.code.device-exception': 'Устройство отклонило запрос',
    'error.code.device-exception.named': 'Устройство отклонило запрос: {name}',
    'error.code.device-timeout': 'Устройство не отвечает',
    'error.code.device-bad-response': 'Устройство прислало повреждённый ответ',
    'error.code.request-aborted': 'Запрос отменён',
    'error.code.protocol-unsupported': 'Не поддерживается для этого протокола',
    'error.code.internal': 'Внутренняя ошибка приложения',
    'error.code.network': 'Сервер приложения недоступен',
    'error.code.invalid-response': 'Сервер вернул некорректный ответ',
    'error.unknown': 'Неизвестная ошибка',

    // --- исключения Modbus ---
    'modbus.exception.1': 'функция не поддерживается',
    'modbus.exception.2': 'недопустимый адрес',
    'modbus.exception.3': 'недопустимое значение',
    'modbus.exception.4': 'сбой устройства',
    'modbus.exception.5': 'запрос принят, выполняется',
    'modbus.exception.6': 'устройство занято',
    'modbus.exception.8': 'ошибка памяти устройства',
    'modbus.exception.10': 'шлюз: путь недоступен',
    'modbus.exception.11': 'шлюз: устройство не ответило',

    // --- проверка значений (ввод пользователя и сервер) ---
    'value.issue.wrong-type': 'Неверный тип значения',
    'value.issue.not-a-number': 'Введите число',
    'value.issue.not-integer': 'Введите целое число',
    'value.issue.below-min': 'Меньше минимума ({min})',
    'value.issue.above-max': 'Больше максимума ({max})',
    'value.issue.not-multiple': 'Значение должно быть кратно {step}',
    'value.issue.not-in-values': 'Такого значения нет в списке',
    'value.issue.invalid-digit': 'Недопустимое значение в разряде {position}',
    'value.issue.too-long': 'Слишком длинное значение (максимум {max} байт)',
    'value.issue.not-ascii': 'Допустимы только латинские символы (ASCII)',
    'value.issue.invalid-hex': 'Ожидаются байты в hex, например 0A FF 10',
    'value.issue.out-of-range': 'Значение вне допустимого диапазона',
    'value.issue.short-buffer': 'Устройство вернуло слишком мало данных',
} as const

/** Проверка: для каждого кода ошибки есть перевод. */
type ClientCode = ErrorCode | 'network' | 'invalid-response'
const exhaustive: Record<`error.code.${ClientCode}`, string> = errorsRu
void exhaustive