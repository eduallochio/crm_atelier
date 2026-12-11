import { NextResponse } from 'next/server'
import { requireAuth, assertPermission } from '@/lib/auth/session'
import { logServerError } from '@/lib/log-error'

// org_service_price_history table does not exist in the Drizzle/Supabase schema.
// Return an empty array to keep the API contract intact without errors.

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  let organizationId: string | undefined
  try {
    const user = await requireAuth()
    organizationId = user.organizationId
    // Price history table not available in current schema
    return NextResponse.json([])
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    }
    if ((error as Error).message === 'SUSPENDED') {
      return NextResponse.json({ error: 'Conta suspensa' }, { status: 403 })
    }
    if ((error as Error).message === 'FORBIDDEN')
      return NextResponse.json({ error: 'Acesso negado' }, { status: 403 })
    logServerError('[GET /api/services/:id/price-history]', error, undefined, organizationId); console.error('[GET /api/services/:id/price-history]', error)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}
