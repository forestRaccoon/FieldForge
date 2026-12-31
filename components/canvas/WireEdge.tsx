'use client'

import { memo, useSyncExternalStore } from 'react'
import { BaseEdge, getSmoothStepPath, type Edge, type EdgeProps } from '@xyflow/react'
import { cn } from '@lib/utils'

/**
 * ok — линия на связи, по проводу идёт обмен; poor — обмен идёт с потерями (диагностика: от 5 % попыток без ответа);
 * fail — линия в ошибке или устройство на конце не отвечает; write — провод на пути записи в устройство.
 */
export type WireFlow = 'none' | 'ok' | 'poor' | 'fail' | 'write'

/** reverse — провод нарисован от устройства к ПК: пакеты записи бегут против направления пути. */
export type WireEdgeType = Edge<{ flow: WireFlow; reverse?: boolean }, 'wire'>

/** Сбой — красный лампы «авария» темы, потери — жёлтый «отклонение». */
const FAIL_COLOR = 'hsl(var(--status-error))'
const POOR_COLOR = 'hsl(var(--status-warning))'

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)'
function subscribeMotion(onChange: () => void) {
    const query = window.matchMedia(REDUCED_MOTION)
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
}

/** «Эффекты анимации» выключены в системе: пунктир обмена не бежит, сбой виден по цвету и знаку. */
function useReducedMotion(): boolean {
    return useSyncExternalStore(
        subscribeMotion,
        () => window.matchMedia(REDUCED_MOTION).matches,
        () => false
    )
}

/**
 * Провод схемы: ступенчатая линия. Обмен идёт — по проводу бежит светлый пунктир (ff-wire-flow); сбой — провод
 * красный, посередине знак обрыва. Знак ставится на середину пути через animateMotion с одной долей пути (keyPoints):
 * координаты точки на ступенчатой линии считать не нужно.
 */
export const WireEdge = memo(function WireEdge(props: EdgeProps<WireEdgeType>) {
    const reduced = useReducedMotion()
    const [path] = getSmoothStepPath({
        sourceX: props.sourceX,
        sourceY: props.sourceY,
        sourcePosition: props.sourcePosition,
        targetX: props.targetX,
        targetY: props.targetY,
        targetPosition: props.targetPosition,
        borderRadius: 18,
        offset: 28,
    })
    const flow = props.data?.flow ?? 'none'

    return (
        <>
            <BaseEdge
                id={props.id}
                path={path}
                style={flow === 'fail' ? { ...props.style, stroke: FAIL_COLOR } : flow === 'poor' ? { ...props.style, stroke: POOR_COLOR } : props.style}
                interactionWidth={props.interactionWidth}
            />
            {/* Без анимации в системе пунктир не рисуется: обычный провод и есть «на связи», сбой виден по цвету и знаку */}
            {(flow === 'ok' || flow === 'poor') && !reduced && <path d={path} fill="none" className="ff-wire-flow pointer-events-none" />}
            {/* Запись: крупные пакеты от ПК к устройству; без анимации — провод просто ярче */}
            {flow === 'write' && (
                <path
                    d={path}
                    fill="none"
                    className={cn('ff-wire-write pointer-events-none', props.data?.reverse && 'ff-wire-write-reverse', reduced && 'ff-wire-still')}
                />
            )}
            {flow === 'fail' && (
                <g className="pointer-events-none">
                    <circle r={7} strokeWidth={1.5} style={{ fill: 'hsl(var(--card))', stroke: FAIL_COLOR }} />
                    <path d="M-2.5 -2.5 L2.5 2.5 M2.5 -2.5 L-2.5 2.5" strokeWidth={1.6} strokeLinecap="round" style={{ stroke: FAIL_COLOR }} />
                    <animateMotion dur="1s" fill="freeze" keyPoints="0.5;0.5" keyTimes="0;1" calcMode="linear" path={path} />
                </g>
            )}
        </>
    )
})
