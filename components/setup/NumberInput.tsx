'use client'

import { useEffect, useRef, useState } from 'react'
import { Input } from '@components/ui/input'
import { cn } from '@lib/utils'

interface NumberInputProps {
    id?: string
    value: number
    /** NaN — поле пустое или не число (форма покажет ошибку). */
    onChange: (value: number) => void
    invalid?: boolean
    className?: string
    placeholder?: string
}

function same(a: number, b: number): boolean {
    return a === b || (Number.isNaN(a) && Number.isNaN(b))
}

/** Числовое поле, в котором можно временно стереть значение и ввести с запятой. */
export function NumberInput({ id, value, onChange, invalid, className, placeholder }: NumberInputProps) {
    const [text, setText] = useState(Number.isFinite(value) ? String(value) : '')
    const last = useRef(value)

    // Значение поменялось снаружи (сброс к умолчаниям) — показываем его
    useEffect(() => {
        if (!same(value, last.current)) {
            last.current = value
            setText(Number.isFinite(value) ? String(value) : '')
        }
    }, [value])

    return (
        <Input
            id={id}
            inputMode="decimal"
            value={text}
            placeholder={placeholder}
            onChange={(e) => {
                const s = e.target.value
                setText(s)
                const n = s.trim() === '' ? Number.NaN : Number(s.replace(',', '.'))
                last.current = n
                onChange(n)
            }}
            className={cn('font-mono', invalid && 'border-destructive', className)}
        />
    )
}