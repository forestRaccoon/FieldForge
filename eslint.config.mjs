import { FlatCompat } from '@eslint/eslintrc'

// eslint-config-next 15 отдаёт только старый формат — подключаем через FlatCompat
const compat = new FlatCompat({ baseDirectory: import.meta.dirname })

const config = [
    {
        ignores: [
            '.next/**',
            '.next-prod/**',
            'dist/**',
            'graphify-out/**',
            'CodesysPumpLib/**',
            'examples/**',
            'next-env.d.ts',
        ],
    },
    ...compat.extends('next/core-web-vitals'),
    {
        rules: {
            'no-restricted-imports': [
                'error',
                {
                    patterns: [
                        {
                            group: ['../*'],
                            message: 'Используй alias @/, @core/, @components/, @lib/ вместо относительных путей через ../',
                        },
                    ],
                },
            ],
        },
    },
    {
        files: ['core/**/*.ts'],
        rules: {
            'no-restricted-imports': [
                'error',
                {
                    patterns: [
                        {
                            group: ['next', 'next/*'],
                            message: 'core/ не должен зависеть от Next.js. Ядро должно быть независимым.',
                        },
                        {
                            group: ['@/app/*', '@components/*', '@lib/*'],
                            message: 'core/ не может импортировать из app/, components/ или lib/. Ядро — независимый слой.',
                        },
                        {
                            group: ['react', 'react-dom'],
                            message: 'core/ не должен зависеть от React. Ядро работает только с Node.js.',
                        },
                    ],
                },
            ],
        },
    },
]

export default config
