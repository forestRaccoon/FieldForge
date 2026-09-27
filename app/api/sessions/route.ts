import { NextResponse } from 'next/server'
import { sessionRegistry } from '@/app/api/_lib/sessionRegistry'
import { ok, withErrorHandling } from '@/app/api/_lib/respond'

export async function GET(): Promise<NextResponse> {
    return withErrorHandling(async () => {
        const names = sessionRegistry.list()

        const sessions = names.map((name) => {
            const manager = sessionRegistry.get(name)
            return {
                fileName: name,
                connectionState: manager?.getConnectionState() ?? 'disconnected',
                transportDescription: manager?.getTransportDescription() ?? null,
            }
        })

        return ok({ sessions })
    })
}