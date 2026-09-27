import { NextResponse } from 'next/server'
import { listNetworkInterfaces } from '@core/system'
import { ok, withErrorHandling } from '@/app/api/_lib/respond'

export async function GET(): Promise<NextResponse> {
    return withErrorHandling(async () => {
        const interfaces = listNetworkInterfaces()
        return ok(interfaces)
    })
}