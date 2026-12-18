import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/auth/session'
import { getSupportWhatsapp } from '@/lib/admin-settings'
import { logServerError } from '@/lib/log-error'

export async function GET() {
  try {
    await requireAuth()
    const phone = await getSupportWhatsapp()
    return NextResponse.json({ phone })
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    }
    if ((error as Error).message === 'SUSPENDED') {
      return NextResponse.json({ error: 'Conta suspensa' }, { status: 403 })
    }
    logServerError('[GET /api/support-whatsapp]', error); console.error('[GET /api/support-whatsapp]', error)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}
