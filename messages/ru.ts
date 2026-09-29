export const ru = {
    // =============================================================================
    // Общее
    // =============================================================================
    'app.name': 'FieldForge',
    'app.loading': 'Загрузка...',
    'common.save': 'Сохранить',
    'common.cancel': 'Отмена',
    'common.delete': 'Удалить',
    'common.confirm': 'Подтвердить',
    'common.close': 'Закрыть',
    'common.back': 'Назад',
    'common.yes': 'Да',
    'common.no': 'Нет',
    'common.error': 'Ошибка',
    'common.success': 'Успешно',
    'common.refresh': 'Обновить',
    'common.change': 'Изменить',
    'common.assign': 'Назначить',
    'common.retry': 'Попробовать снова',
    'common.loading': 'Загрузка...',

    // =============================================================================
    // Список проектов
    // =============================================================================
    'projects.title': 'Проекты',
    'projects.empty': 'Проектов пока нет',
    'projects.new': 'Новый проект',
    'projects.open': 'Открыть',
    'projects.delete.confirm': 'Удалить проект «{name}»?',

    // =============================================================================
    // Проект
    // =============================================================================
    'project.name': 'Имя проекта',
    'project.connection': 'Подключение',
    'project.save': 'Сохранить проект',
    'project.saving': 'Сохранение...',
    'project.unsavedChanges': 'Есть несохранённые изменения',
    'project.list': 'К списку проектов',
    'project.created': 'Проект «{name}» создан',
    'project.deleted': 'Проект «{name}» удалён',
    'project.saved': 'Проект сохранён',
    'project.devicesEmpty': 'Устройств нет',
    'project.disabledDevices': 'Отключено',
    'project.scan.rtu': 'Сканировать шину',
    'project.scan.tcp': 'Сканировать сеть',
    'project.savedButReconnectFailed':
        'Проект сохранён, но не удалось восстановить соединение. Переподключитесь вручную.',

    // =============================================================================
    // Создание проекта
    // =============================================================================
    'newProject.title': 'Новый проект',
    'newProject.description': 'Укажите имя проекта и настройте подключение к оборудованию',
    'newProject.namePlaceholder': 'Насосная станция, цех 1',
    'newProject.connectionType': 'Тип подключения',
    'newProject.connectionType.rtu': 'RTU (COM-порт)',
    'newProject.connectionType.tcp': 'TCP (сеть)',
    'newProject.comPort': 'COM-порт',
    'newProject.noComPorts': 'COM-порты не обнаружены',
    'newProject.noInterfaces': 'Сетевые интерфейсы не обнаружены',
    'newProject.baudRate': 'Скорость',
    'newProject.baudRate.unit': '{rate} бод',
    'newProject.networkInterface': 'Сетевой интерфейс',
    'newProject.create': 'Создать',
    'newProject.creating': 'Создание...',
    'newProject.nameRequired': 'Введите имя проекта',
    'newProject.loadInterfacesError': 'Не удалось получить список портов и интерфейсов',
    'newProject.createError': 'Ошибка создания',

    // =============================================================================
    // Каталог профилей
    // =============================================================================
    'catalog.title': 'Каталог устройств',
    'catalog.empty': 'Профили не загружены',
    'catalog.import': 'Импортировать',
    'catalog.export': 'Экспортировать',
    'catalog.delete.confirm': 'Удалить профиль «{key}»?',
    'catalog.version.one': 'версия',
    'catalog.version.few': 'версии',
    'catalog.version.many': 'версий',
    'catalog.loadError': 'Не удалось загрузить профиль',

    // =============================================================================
    // Импорт профиля
    // =============================================================================
    'import.title': 'Импорт профиля',
    'import.description': 'Выберите JSON-файл профиля или вставьте содержимое вручную',
    'import.chooseFile': 'Выбрать файл',
    'import.or': 'или',
    'import.pastePlaceholder': 'Вставьте сюда JSON профиля...',
    'import.continue': 'Продолжить',
    'import.ready': 'готов к импорту',
    'import.importing': 'Импорт...',
    'import.exists': 'Профиль уже существует',
    'import.cantImport': 'Профиль не может быть импортирован из-за конфликтов',
    'import.overwrite': 'Перезаписать',
    'import.import': 'Импортировать',
    'import.back': 'Назад',
    'import.pasteError': 'Вставьте JSON профиля',
    'import.readError': 'Не удалось прочитать файл',
    'import.imported': 'Профиль {key} импортирован',
    'import.overwritten': 'Профиль {key} перезаписан',

    // =============================================================================
    // Настройки
    // =============================================================================
    'settings.title': 'Настройки',
    'settings.language': 'Язык интерфейса',
    'settings.about': 'О программе',
    'settings.version': 'Версия {version}',
    'settings.description': 'конфигуратор Modbus-устройств',
    'settings.profiles': 'Профили устройств',
    'settings.profilesHint': 'Каталог профилей. Экспортируйте для резервной копии или переноса. Импорт добавляет новые и перезаписывает существующие.',
    'settings.exportProfiles': 'Экспортировать профили',
    'settings.importProfiles': 'Импортировать профили',
    'settings.projects': 'Проекты',
    'settings.projectsHint': 'Ваши проекты. Экспортируйте для резервной копии или переноса. Импорт добавляет новые и перезаписывает существующие.',
    'settings.exportProjects': 'Экспортировать проекты',
    'settings.importProjects': 'Импортировать проекты',
    'settings.importProfilesResult': 'Профили импортированы: +{added}, перезаписано {overwritten}',
    'settings.importProjectsResult': 'Проекты импортированы: +{added}, перезаписано {overwritten}',
    // =============================================================================
    // Окружение
    // =============================================================================
    'environment.title': 'Параметры подключения',
    'environment.rtuHint': 'Настройки COM-порта для связи с устройствами на шине',
    'environment.tcpHint': 'Настройки сетевого окружения для сканирования',
    'environment.port': 'COM-порт',
    'environment.baudRate': 'Скорость',
    'environment.baudRate.unit': '{rate} бод',
    'environment.dataBits': 'Биты данных',
    'environment.parity': 'Чётность',
    'environment.parity.none': 'Нет',
    'environment.parity.even': 'Чётная',
    'environment.parity.odd': 'Нечётная',
    'environment.stopBits': 'Стоп-биты',
    'environment.timeout': 'Таймаут, мс',
    'environment.retries': 'Повторы',
    'environment.interFrameDelay': 'Межкадровая пауза, мс',
    'environment.interFrameDelayHint': 'Дополнительная пауза между запросами. Оставьте 0, если не уверены.',
    'environment.interface': 'Сетевой интерфейс',
    'environment.network': 'Подсеть',
    'environment.networkHint': 'Формат CIDR. Сканирование пройдёт по всем адресам подсети.',
    'environment.modbusPort': 'Порт Modbus',
    'environment.unitId': 'Unit ID',
    'environment.concurrency': 'Параллельно IP',
    'environment.updated': 'Параметры окружения обновлены. Не забудьте сохранить проект.',
    'environment.workTimeout': 'Таймаут чтения/записи, мс',
    'environment.workTimeoutHint': 'Сколько ждать ответа от устройства при обычной работе. 1000 мс — рабочий дефолт.',
    'environment.scanSection': 'Сканирование',
    'environment.scanTimeout': 'Таймаут скана, мс',
    'environment.scanConcurrency': 'Параллельно IP',
    'environment.scanHint': 'Таймаут — сколько ждать Modbus-ответа от каждого IP. Параллельно IP — сколько адресов проверять одновременно. Для виртуальных машин увеличьте таймаут и уменьшите параллельность.',
    'environment.maxReadRegisters': 'Максимум регистров за один запрос',
    'environment.maxReadRegistersHint':
        'Стандарт Modbus разрешает до 125 регистров, но многие устройства (особенно ПЧ) отдают только 5–16. Если параметры не читаются — уменьшите это значение.',

    // =============================================================================
    // Интерфейсы
    // =============================================================================
    'interface.notConfigured': 'не настроен',
    'interface.virtual': 'виртуальный',

    // =============================================================================
    // Соединение
    // =============================================================================
    'connection.connect': 'Подключить',
    'connection.disconnect': 'Отключить',
    'connection.changeSettings': 'Изменить параметры подключения',
    'connection.established': 'Соединение установлено',
    'connection.closed': 'Соединение закрыто',
    'connection.failed': 'Не удалось подключиться к оборудованию',
    'connection.connecting': 'Подключение...',
    // =============================================================================
    // Устройство
    // =============================================================================
    'device.read': 'Прочитать',
    'device.write': 'Записать',
    'device.readAll': 'Прочитать всё',
    'device.writeChanges': 'Записать изменения ({count})',
    'device.unknown': 'Unknown',
    'device.assignProfile': 'Назначить профиль',
    'device.properties': 'Свойства',
    'device.delete.confirm': 'Удалить устройство «{name}»?',
    'device.enabled': 'Включено',
    'device.address': 'Адрес',
    'device.profileNotAssigned': 'Профиль не назначен',
    'device.changeProfile': 'Сменить профиль',
    'device.byteOrder': 'Порядок байт',
    'device.deleteDevice': 'Удалить устройство',
    'device.notIdentified': 'Устройство не опознано',
    'device.assignProfileHint': 'Назначьте профиль в панели справа',
    'device.selectHint': 'Выберите устройство слева',
    'device.profileNotFound': 'Профиль не найден в каталоге',
    'device.addedCount': 'Добавлено устройств: {count}',
    'device.noNewDevices': 'Новых устройств не найдено',
    'device.addToProject': 'Добавить в проект ({count})',
    'device.readError': 'Ошибка чтения',
    'device.writeError': 'Ошибка записи',
    'device.loadError': 'Не удалось загрузить проект',
    'device.saveError': 'Ошибка сохранения',
    'device.identify': 'Опознать',
    'device.identified': 'Опознано: {name}',
    'device.identifyFailed': 'Не удалось опознать устройство',
    'device.image': 'Изображение',
    'device.imageUpload': 'Загрузить изображение',
    'device.imageReplace': 'Заменить изображение',
    'device.imageDelete': 'Удалить изображение',
    'device.imageDeleteConfirm': 'Удалить изображение устройства?',
    'device.imageUploaded': 'Изображение загружено',
    'device.imageDeleted': 'Изображение удалено',
    'device.imageHint': 'PNG, JPG, SVG, WebP или GIF. Максимум 1 МБ.',
    'device.versions': 'Версии',
    // =============================================================================
    // Параметры
    // =============================================================================
    'parameter.configuration': 'Конфигурация',
    'parameter.monitoring': 'Мониторинг',
    'parameter.communication': 'Связь',
    'parameter.default': 'Значение по умолчанию',
    'parameter.notRead': 'Не прочитано',
    'parameter.modified': 'Изменено',
    'parameter.cancelEdit': 'Отменить изменение',
    'parameter.apply': 'Применить',
    'parameter.cancel': 'Отменить',
    'parameter.cancelAll': 'Отменить все изменения',
    'parameter.min': 'Минимум: {value}',
    'parameter.max': 'Максимум: {value}',
    'parameter.shortModified': '{count} изм.',
    'parameter.searchPlaceholder': 'Поиск по названию, ключу или адресу...',
    'parameter.clearSearch': 'Очистить поиск',
    'parameter.searchResults': 'Найдено: {count}',
    'parameter.nothingFound': 'Ничего не найдено',
    'parameter.toggleAddressFormat': 'Переключить формат адреса (DEC/HEX)',
    // =============================================================================
    // Профиль
    // =============================================================================
    'profile.assign': 'Назначить профиль',
    'profile.search': 'Поиск по вендору, модели или коду',
    'profile.catalogEmpty': 'Каталог пуст. Импортируйте профили через раздел «Каталог».',
    'profile.nothingFound': 'Ничего не найдено',
    'profile.assigned': 'Профиль назначен: {name}',
    'profile.notLoaded': 'Профиль не загружен',

    // =============================================================================
    // Порядок байт
    // =============================================================================
    'byteOrder.title': 'Порядок байт',
    'byteOrder.hint': 'Порядок интерпретации 32-битных значений (real, int32, uint32). Для 16-битных значений применяется только перестановка байт.',
    'byteOrder.swapBytes': 'Изменить порядок байт внутри регистра',
    'byteOrder.swapWords': 'Изменить порядок регистров',
    'byteOrder.current': 'Текущий формат:',

    // =============================================================================
    // Сканирование
    // =============================================================================
    'scan.title': 'Сканирование',
    'scan.starting': 'Запуск...',
    'scan.progress': 'Проверено {scanned} из {total}',
    'scan.found': 'Найдено: {count}',
    'scan.foundDevice': 'Найдено: {name} ({address})',
    'scan.cancel': 'Отменить',
    'scan.done': 'Готово',
    'scan.cancelled': 'Отменено',
    'scan.connectionLost': 'Соединение потеряно',
    'scan.startError': 'Ошибка запуска',
    'scan.nothingFound': 'Устройства не обнаружены',

    // =============================================================================
    // Разряды
    // =============================================================================
    'digits.description': 'Каждый разряд настраивается отдельно. Итоговое значение:',
    'digits.position': 'разряд {position} (×10^{power})',

    // =============================================================================
    // Ошибки
    // =============================================================================
    'error.connection': 'Ошибка соединения',
    'error.sessionNotOpen': 'Проект не открыт',
    'error.timeout': 'Таймаут ответа',
    'error.profileNotFound': 'Профиль не найден',
    'error.missingProfiles': 'В каталоге отсутствуют профили: {list}',
    'error.readError': 'Ошибка чтения данных',
    'error.writeError': 'Ошибка записи данных',
    'error.invalidResponse': 'Сервер вернул некорректный ответ',
    'error.unknown': 'Неизвестная ошибка',
    'error.deviceSession':
        'Не удалось получить сессию устройства. Переоткройте проект или переподключитесь.',
    'error.deviceNotIdentified':
        'Устройство не опознано. Назначьте профиль.',

    // =============================================================================
    // Тосты
    // =============================================================================
    'toast.readWithErrors': 'Прочитано с ошибками: {count} параметров не ответили',
    'toast.writtenCount': 'Записано параметров: {count}',
    'toast.writeFailed': 'Не удалось записать: {list}',

    'device.name': 'Имя',
    'device.profile': 'Профиль',

    // Импорт/экспорт проектов
    'projects.import': 'Импортировать',
    'projects.importing': 'Импорт...',
    'project.export': 'Экспортировать',
    'project.exportHint': 'Скачать проект вместе со всеми используемыми профилями',
    'project.imported': 'Проект «{name}» импортирован (профилей: {count})',
    'project.importError': 'Ошибка импорта проекта',

    'catalog.modelsCount': 'моделей',
    'catalog.versionsCount': 'версий',
    'catalog.backToVendors': 'К списку вендоров',
    'catalog.deleted': 'Профиль {key} удалён',
    'catalog.exported': 'Профиль экспортирован',

    // Вендор
    'vendor.editTitle': 'Редактировать вендора',
    'vendor.name': 'Имя вендора',
    'vendor.nameRequired': 'Введите имя вендора',
    'vendor.descriptionRu': 'Описание (русский)',
    'vendor.descriptionEn': 'Описание (английский)',
    'vendor.descriptionPlaceholder': 'Краткое описание производителя',
    'vendor.website': 'Сайт',
    'vendor.icon': 'Логотип',
    'vendor.iconUpload': 'Загрузить логотип',
    'vendor.iconReplace': 'Заменить логотип',
    'vendor.iconDelete': 'Удалить логотип',
    'vendor.iconDeleteConfirm': 'Удалить логотип вендора?',
    'vendor.iconHint': 'PNG, JPG, SVG, WebP или GIF. Максимум 1 МБ.',
    'vendor.iconUploaded': 'Логотип загружен',
    'vendor.iconDeleted': 'Логотип удалён',
    'vendor.saved': 'Информация о вендоре сохранена',
    'vendor.delete': 'Удалить вендора',
    'vendor.deleteConfirm':
        'Удалить вендора «{name}» вместе со всеми профилями ({count} шт.)?\n\nЭто действие необратимо. Все профили устройств этого вендора будут удалены.',
    'vendor.deleted': 'Вендор «{name}» удалён ({count} профилей)',


} as const

export type TranslationKey = keyof typeof ru