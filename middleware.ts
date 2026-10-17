import { NextResponse, type NextRequest } from 'next/server'
import { rejectReason } from '@/app/api/_lib/guard'

export function middleware(request: NextRequest): NextResponse {
    const reason = rejectReason(request)
    if (reason) return NextResponse.json({ ok: false, error: { code: 'forbidden', message: reason } }, { status: 403 })
    return NextResponse.next()
}

// Импорт архивов проверяет запрос сам (rejectReason): через middleware тело буферизуется и обрезается
export const config = { matcher: '/api/((?!system/import/).*)' }
