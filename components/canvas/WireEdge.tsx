'use client'

import { memo, useSyncExternalStore } from 'react'
import { BaseEdge, getSmoothStepPath, type Edge, type EdgeProps } from '@xyflow/react'

/** ok — линия на связи, по проводу идёт обмен; fail — линия в ошибке или устройство на конце не отвечает. */
export type WireFlow = 'none' | 'ok' | 'fail'

export type WireEdgeType = Edge<{ flow: WireFlow }, 'wire'>

const FAIL_COLOR = 'rgb(239 68 68)'
const DOTS = 3
const DURATION_S = 2

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)'
function subscribeMotion(onChange: () => void) {
    const query = window.matchMedia(REDUCED_MOTION)
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
}

/** «Эффекты анимации» выключены в системе: точки не бегут и не мигают, но состояние провода видно. */
function useReducedMotion(): boolean {
    return useSyncExternalStore(
        subscribeMotion,
        () => window.matchMedia(REDUCED_MOTION).matches,
        () => false
    )
}

/**
 * Провод схемы: ступенчатая линия. Обмен идёт — по ней бегут точки; сбой — красные точки стоят на местах
 * и мигают. Точка на месте — animateMotion с одной и той же долей пути (keyPoints), координаты считать не нужно.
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
    const moving = flow === 'ok' && !reduced

    return (
        <>
            <BaseEdge id={props.id} path={path} style={props.style} interactionWidth={props.interactionWidth} />
            {flow !== 'none' &&
                Array.from({ length: DOTS }, (_, i) => {
                    const at = String((i + 1) / (DOTS + 1))
                    return (
                        <circle key={i} r={2.5} className="pointer-events-none" fill={flow === 'fail' ? FAIL_COLOR : '#fff'} opacity={0.85}>
                            {moving ? (
                                <animateMotion dur={`${DURATION_S}s`} begin={`${(-DURATION_S * i) / DOTS}s`} repeatCount="indefinite" path={path} />
                            ) : (
                                <animateMotion dur="1s" fill="freeze" keyPoints={`${at};${at}`} keyTimes="0;1" calcMode="linear" path={path} />
                            )}
                            {flow === 'fail' && !reduced && (
                                <animate attributeName="opacity" values="0.9;0.25;0.9" dur="1.4s" repeatCount="indefinite" />
                            )}
                        </circle>
                    )
                })}
        </>
    )
})
