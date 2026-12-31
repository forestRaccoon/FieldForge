'use client'

import { Search, X } from 'lucide-react'
import { cn } from '@lib/utils'
import { Input } from './input'

interface SearchInputProps {
    value: string
    onChange: (value: string) => void
    placeholder: string
    /** «Найдено 3 из 12» — показывается справа, пока введён запрос. */
    counter?: string
    className?: string
}

/** Поле поиска: иконка, крестик очистки (и Esc), счётчик найденного. */
export function SearchInput({ value, onChange, placeholder, counter, className }: SearchInputProps) {
    return (
        <div className={cn('relative', className)}>
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
                type="search"
                value={value}
                onChange={(e) => onChange(e.target.value)}
                onKeyDown={(e) => e.key === 'Escape' && onChange('')}
                placeholder={placeholder}
                aria-label={placeholder}
                className="pl-8 pr-28 [&::-webkit-search-cancel-button]:hidden"
            />
            <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1.5">
                {value && counter && <span className="text-xs text-muted-foreground">{counter}</span>}
                {value && (
                    <button
                        type="button"
                        onClick={() => onChange('')}
                        className="rounded p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                        aria-label="×"
                    >
                        <X className="h-3.5 w-3.5" />
                    </button>
                )}
            </div>
        </div>
    )
}
