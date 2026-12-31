export const connectionRu = {
    'connection.state.stopped': 'Отключено',
    'connection.state.connecting': 'Подключение…',
    'connection.state.connected': 'Подключено',
    'connection.state.error': 'Ошибка связи',

    'connection.connect': 'Подключить оборудование',
    'connection.disconnect': 'Отключить оборудование',
    'connection.settings': 'Параметры подключения',
    'connection.connected': 'Оборудование подключено',
    'connection.disconnected': 'Оборудование отключено',
    'connection.connectFailed': 'Не удалось подключиться к оборудованию',
    'connection.endpoints': 'Соединений: {ok} из {total}',
    'connection.busy': '{link} занят проектом «{name}»',
    'connection.busy.title': 'Линия {link} ждёт порт',
    'connection.busy.text':
        'Порт держит проект «{name}». Линия подключится сама, когда он освободит порт. Если забрать порт сейчас, в том проекте линия отключится.',
    'connection.takenBy': 'Порт забрал проект «{name}»',
    'connection.takenBy.title': 'Линия {link} отключена',
    'connection.takenBy.text': 'Порт забрал проект «{name}». Чтобы снова работать с этой линией, заберите порт обратно.',
    'connection.takeover': 'Забрать порт',
    'connection.takeover.done': 'Порт {link} теперь у этого проекта',
    'connection.hide': 'Скрыть',

    'stream.lost': 'Нет связи с сервером приложения. Переподключение…',
    'stream.restored': 'Связь с сервером восстановлена',

    'link.serial': 'COM-порт',
    'link.ip': 'Сеть',
    'link.can': 'CAN-адаптер',
} as const