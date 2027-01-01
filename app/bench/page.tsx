'use client'

import { useBenchEvents } from '@lib/hooks'
import { BenchView } from '@components/bench/BenchView'

export default function BenchPage() {
    useBenchEvents()
    return <BenchView />
}
