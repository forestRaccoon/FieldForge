import { NextResponse } from 'next/server'
import { listComPorts } from '@core/system'
import { ok, withErrorHandling } from '@/app/api/_lib/respond'

export async function GET(): Promise<NextResponse> {
    return withErrorHandling(async () => {
        const ports = await listComPorts()
        return ok(ports)
    })
}