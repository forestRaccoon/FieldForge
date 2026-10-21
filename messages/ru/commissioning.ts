export const commissioningRu = {
    'commissioning.title': 'Быстрый запуск',
    'commissioning.menu': 'Быстрый запуск…',
    'commissioning.button': 'Быстрый запуск',
    'commissioning.reading': 'Чтение параметров с привода…',
    'commissioning.offline':
        'Нет связи с приводом: значения не прочитаны. Заполнить шаги можно и сейчас — записать получится после подключения.',
    'commissioning.presets': 'Готовые варианты:',
    'commissioning.empty': 'В этом шаге нет параметров для текущего протокола.',
    'commissioning.back': 'Назад',
    'commissioning.next': 'Далее',
    'commissioning.toSummary': 'К итогу',
    'commissioning.stepOf': 'Шаг {n} из {total}',
    'commissioning.done': 'Готово',
    'commissioning.write': 'Записать ({count})',
    'commissioning.summary': 'Итог',
    'commissioning.summaryHint':
        'Введённое вами записывается как есть. Пропущенное — значением по умолчанию из профиля: снимите отметку, чтобы оставить значение привода. Параметры связи без правки не меняются.',
    'commissioning.writtenHint':
        'Записано. Сохраните настройку как шаблон, чтобы применять её к таким же приводам.',
    'commissioning.col.parameter': 'Параметр',
    'commissioning.col.device': 'На приводе',
    'commissioning.col.write': 'Будет записано',
    'commissioning.col.source': 'Источник',
    'commissioning.kind.edited': 'Введено',
    'commissioning.kind.default': 'По умолчанию',
    'commissioning.kind.same': 'Уже по умолчанию',
    'commissioning.kind.keep': 'Не меняется',
    'commissioning.reason.connection': 'Параметр связи — не меняется',
    'commissioning.reason.noDefault': 'Нет значения по умолчанию',
    'commissioning.reason.variant': 'По умолчанию зависит от модели',
    'commissioning.field.default': 'По умолчанию: {value}',
    'commissioning.field.variant': 'По умолчанию зависит от модели — опознайте привод',
    'commissioning.field.connection': 'Параметр связи: без правки не меняется',

    'commissioning.step.prepare': 'Подготовка',
    'commissioning.step.motor': 'Двигатель',
    'commissioning.step.autotune': 'Автонастройка',
    'commissioning.step.commands': 'Команды пуска',
    'commissioning.step.reference': 'Задание частоты',
    'commissioning.step.limits': 'Диапазон и разгон',
    'commissioning.step.io': 'Входы и выходы',
    'commissioning.step.protection': 'Защиты',
    'commissioning.step.communication': 'Связь',
    'commissioning.hint.prepare': 'Режим управления и общие настройки привода.',
    'commissioning.hint.motor':
        'Данные с шильдика двигателя. Напряжение и ток — для схемы, по которой двигатель подключён (звезда или треугольник).',
    'commissioning.hint.autotune':
        'Привод измерит параметры двигателя. Для автонастройки с вращением отсоедините двигатель от механизма. Запуск автонастройки — команда пуска, она выполняется на приводе.',
    'commissioning.hint.commands': 'Откуда привод получает команды пуска и останова: панель, клеммы или сеть.',
    'commissioning.hint.reference': 'Откуда берётся задание частоты и как масштабируется аналоговый вход.',
    'commissioning.hint.limits': 'Пределы частоты, время разгона и торможения, способ останова.',
    'commissioning.hint.io': 'Функции дискретных входов, реле и аналоговых выходов.',
    'commissioning.hint.protection': 'Защита двигателя, реакция на обрыв сигнала и потерю связи, автоперезапуск.',
    'commissioning.hint.communication':
        'Адрес и скорость обмена. После записи связь пойдёт на новых настройках — приложение предложит перевести порт.',

    'commissioning.check.powerHigh':
        'Мощность {power} кВт больше электрической мощности по шильдику ({formula} = {electric} кВт). Проверьте мощность, напряжение и ток.',
    'commissioning.check.powerLow':
        'Мощность {power} кВт заметно меньше {formula} = {electric} кВт. Возможно, ток указан для другой схемы подключения (треугольник вместо звезды).',
    'commissioning.check.syncSpeed':
        'Скорость {speed} об/мин равна синхронной. Для асинхронного двигателя укажите номинальную скорость с шильдика — она меньше на скольжение (например, 1450 вместо 1500).',
    'commissioning.check.slip':
        'Скорость {speed} об/мин не похожа на номинальную для {frequency} Гц (скольжение {slip} %). Проверьте частоту и скорость.',
    'commissioning.check.driveCurrent': 'Ток двигателя {motor} А больше номинального тока ПЧ {drive} А.',
}
