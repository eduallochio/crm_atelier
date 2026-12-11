import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { orgServiceOrderHistory, orgServiceOrders } from '@/lib/db/schema'
import { eq, and, desc } from 'drizzle-orm'
import { requireAuth, assertPermission } from '@/lib/auth/session'
import { logServerError } from '@/lib/log-error'

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  let organizationId: string | undefined
  try {
    const user = await requireAuth()
    assertPermission(user, 'ordens_servico')
    organizationId = user.organizationId
    const { id } = await params

    // Verify order belongs to org, then fetch history
    const history = await db
      .select({
        id:            orgServiceOrderHistory.id,
        orderId:       orgServiceOrderHistory.orderId,
        organizationId: orgServiceOrderHistory.organizationId,
        userEmail:     orgServiceOrderHistory.userEmail,
        campoAlterado: orgServiceOrderHistory.campoAlterado,
        valorAnterior: orgServiceOrderHistory.valorAnterior,
        valorNovo:     orgServiceOrderHistory.valorNovo,
        createdAt:     orgServiceOrderHistory.createdAt,
      })
      .from(orgServiceOrderHistory)
      .innerJoin(orgServiceOrders, eq(orgServiceOrders.id, orgServiceOrderHistory.orderId))
      .where(and(
        eq(orgServiceOrderHistory.orderId, id),
        eq(orgServiceOrders.organizationId, user.organizationId)
      ))
      .orderBy(desc(orgServiceOrderHistory.createdAt))

    return NextResponse.json(history)
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    }
    if ((error as Error).message === 'SUSPENDED')
      return NextResponse.json({ error: 'Conta suspensa' }, { status: 403 })
    if ((error as Error).message === 'FORBIDDEN')
      return NextResponse.json({ error: 'Acesso negado' }, { status: 403 })
    logServerError('[GET /api/orders/:id/history]', error, undefined, organizationId); console.error('[GET /api/orders/:id/history]', error)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}
