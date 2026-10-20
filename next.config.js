/** @type {import('next').NextConfig} */
const nextConfig = {
    reactStrictMode: true,

    // Production-сборка — в своей папке: `next dev` пишет в .next и, работая рядом, портит манифесты сборки
    // (страница начинает ссылаться на dev-скрипты main-app.js без хешей — интерфейс не загружается).
    // NODE_ENV задают `next build` и scripts/server.mjs до чтения конфига.
    distDir: process.env.NODE_ENV === 'production' ? '.next-prod' : '.next',

    // Отключаем проверку ESLint при сборке — делаем её отдельной командой `npm run lint`.
    // Сборка не должна падать из-за стилистических замечаний.
    eslint: {
        ignoreDuringBuilds: true,
    },

    // Отключаем проверку TypeScript при сборке по той же причине.
    // Проверка типов — отдельной командой `npx tsc --noEmit`.
    typescript: {
        ignoreBuildErrors: false, // ← оставляем проверку типов, это критично
    },

    // Внешние пакеты, которые нельзя бандлить — они должны работать в Node.js как есть.
    // Это нативные библиотеки, у них есть .node-бинарники.
    serverExternalPackages: [
        'modbus-serial',
        'serialport',
        '@serialport/bindings-cpp',
    ],

    experimental: {
        // Middleware защищает и загрузку руководств PDF (до 200 МБ); по умолчанию Next обрезает тело
        // запросов через middleware до 10 МБ. shortcut: тело буферизуется Next целиком — для 200 МБ это допустимо.
        middlewareClientMaxBodySize: '210mb',
    },

    // Dev-сервер слушает 0.0.0.0: приложение открывают с других машин локальной сети (ноутбук наладчика).
    // Без списка Next.js предупреждает о cross-origin запросах к /_next/* и в будущих версиях начнёт их блокировать.
    // Действует только в `next dev`; шаблон — по сегментам адреса. Next сам разрешает только localhost и адрес из -H:
    // при -H 0.0.0.0 вход по http://127.0.0.1 тоже считается чужим.
    allowedDevOrigins: ['127.0.0.1', '192.168.*.*', '10.*.*.*'],

    // Логирование запросов в dev-режиме
    logging: {
        fetches: {
            fullUrl: true,
        },
    },
}

module.exports = nextConfig