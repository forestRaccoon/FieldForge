'use client'

import { useEffect, useRef, useState } from 'react'
import { ImagePlus, Loader2, X } from 'lucide-react'
import { PROTOCOL_COLORS, PROTOCOLS } from '@core/models'
import { api } from '@lib/api'
import { useErrorToast } from '@lib/hooks'
import { cn } from '@lib/utils'
import { useTranslation } from '@/messages'

interface ProjectCoverProps {
    projectId: string | null
    imageUrl: string | null
    /** Новая обложка (url) или null — вернулся рисунок по умолчанию. */
    onChange?: (imageUrl: string | null) => void
    className?: string
}

/** Обложка проекта: загруженное фото или схема по умолчанию; при наведении — сменить или убрать. */
export function ProjectCover({ projectId, imageUrl, onChange, className }: ProjectCoverProps) {
    const { t } = useTranslation()
    const showError = useErrorToast()
    const fileRef = useRef<HTMLInputElement>(null)
    const [busy, setBusy] = useState(false)
    const [failed, setFailed] = useState(false)
    useEffect(() => setFailed(false), [imageUrl])

    const editable = projectId !== null && onChange !== undefined
    const url = projectId ? `/api/projects/${encodeURIComponent(projectId)}/image` : ''

    async function upload(file: File) {
        setBusy(true)
        try {
            const form = new FormData()
            form.append('file', file)
            const { imageUrl: next } = await api.upload<{ imageUrl: string }>(url, form)
            onChange?.(next)
        } catch (e) {
            showError(e)
        } finally {
            setBusy(false)
        }
    }

    async function remove() {
        setBusy(true)
        try {
            await api.delete(url)
            onChange?.(null)
        } catch (e) {
            showError(e)
        } finally {
            setBusy(false)
        }
    }

    return (
        <div className={cn('group relative h-32 overflow-hidden bg-background', className)}>
            {imageUrl && !failed ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={imageUrl} alt="" onError={() => setFailed(true)} className="h-full w-full object-cover" />
            ) : (
                <DefaultCover seed={projectId ?? ''} />
            )}

            {editable && (
                <div className="absolute inset-0 flex items-end justify-end gap-1.5 bg-gradient-to-t from-black/60 via-transparent p-2 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
                    <CoverButton onClick={() => fileRef.current?.click()} disabled={busy} title={t('home.cover.change')}>
                        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImagePlus className="h-3.5 w-3.5" />}
                        {t('home.cover.change')}
                    </CoverButton>
                    {imageUrl && (
                        <CoverButton onClick={() => void remove()} disabled={busy} title={t('home.cover.remove')}>
                            <X className="h-3.5 w-3.5" />
                        </CoverButton>
                    )}
                </div>
            )}
            <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
                className="hidden"
                onChange={(e) => {
                    const file = e.target.files?.[0]
                    e.target.value = ''
                    if (file) void upload(file)
                }}
            />
        </div>
    )
}

function CoverButton({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
    return (
        <button
            type="button"
            className="flex h-7 items-center gap-1.5 rounded-md border border-white/15 bg-black/60 px-2 text-xs text-white backdrop-blur transition-colors hover:bg-black/80 disabled:opacity-60"
            {...props}
        >
            {children}
        </button>
    )
}

// =============================================================================
// РИСУНОК ПО УМОЛЧАНИЮ: ПК и линия с устройствами на сетке
// =============================================================================

/** Цвета проводов зависят от проекта: обложки в списке не одинаковые. */
function DefaultCover({ seed }: { seed: string }) {
    let hash = 0
    for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) | 0
    const pick = (n: number) => PROTOCOL_COLORS[PROTOCOLS[Math.abs(hash + n * 7) % PROTOCOLS.length]]
    const [a, b] = [pick(0), pick(1)]
    const devices = [70, 140, 210, 280]

    return (
        <svg viewBox="0 0 360 128" preserveAspectRatio="xMidYMid slice" className="h-full w-full" aria-hidden>
            <defs>
                <pattern id={`grid-${seed}`} width="16" height="16" patternUnits="userSpaceOnUse">
                    <path d="M16 0H0V16" fill="none" stroke="hsl(var(--border))" strokeWidth="0.6" opacity="0.6" />
                </pattern>
                <radialGradient id={`glow-${seed}`} cx="30%" cy="10%" r="90%">
                    <stop offset="0%" stopColor={a} stopOpacity="0.22" />
                    <stop offset="100%" stopColor={a} stopOpacity="0" />
                </radialGradient>
            </defs>
            <rect width="360" height="128" fill="hsl(var(--card))" />
            <rect width="360" height="128" fill={`url(#grid-${seed})`} />
            <rect width="360" height="128" fill={`url(#glow-${seed})`} />

            {/* ПК */}
            <rect x="20" y="16" width="52" height="34" rx="4" fill="hsl(var(--background))" stroke="hsl(var(--muted-foreground))" strokeOpacity="0.5" />
            <rect x="26" y="21" width="28" height="17" rx="1.5" fill={a} opacity="0.35" />
            <rect x="58" y="21" width="9" height="24" rx="1.5" fill="none" stroke="hsl(var(--muted-foreground))" strokeOpacity="0.6" />

            {/* шина: от ПК вниз и вдоль ряда устройств */}
            <path d={`M46 50 V72 H${devices[3]}`} fill="none" stroke={a} strokeWidth="2.5" strokeLinecap="round" />
            <path d={`M46 50 V64 Q46 60 50 60 H330 V84`} fill="none" stroke={b} strokeWidth="2" strokeDasharray="5 4" opacity="0.8" />

            {devices.map((x, i) => (
                <g key={x}>
                    <path d={`M${x} 72 V86`} stroke={a} strokeWidth="2.5" strokeLinecap="round" />
                    <circle cx={x} cy="72" r="3" fill={a} />
                    <rect x={x - 14} y="86" width="28" height="30" rx="3" fill="hsl(var(--background))" stroke="hsl(var(--muted-foreground))" strokeOpacity="0.45" />
                    <rect x={x - 9} y="91" width="18" height="6" rx="1" fill="hsl(var(--muted-foreground))" opacity={0.25 + (i % 2) * 0.15} />
                    <path d={`M${x - 8} 103 H${x + 8} M${x - 8} 108 H${x + 8}`} stroke="hsl(var(--muted-foreground))" strokeOpacity="0.35" strokeWidth="1.5" />
                </g>
            ))}
            <rect x="316" y="84" width="28" height="32" rx="3" fill="hsl(var(--background))" stroke={b} strokeOpacity="0.7" strokeDasharray="3 2" />
        </svg>
    )
}
