import { NextResponse } from 'next/server'
import { requireAuth, assertPermission } from '@/lib/auth/session'
import { db } from '@/lib/db'
import { orgReceivables, orgTransactions, orgServiceOrders, orgDeletionLog } from '@/lib/db/schema'
import { eq, and, sql as drizzleSql } from 'drizzle-orm'
import { logServerError } from '@/lib/log-error'
import { requireProPlan } from '@/lib/plan-limits'

const toDateStr = (v: unknown): string | null => {
  if (!v) return null
  if (v instanceof Date) return v.toISOString().split('T')[0]
  return String(v).split('T')[0]
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuth()
    assertPermission(user, 'financeiro')
    await requireProPlan(user.organizationId)
    const body = await request.json()
    const { id } = await params

    // Fetch current record for merge
    const [c] = await db
      .select()
      .from(orgReceivables)
      .where(
        and(
          eq(orgReceivables.id, id),
          eq(orgReceivables.organizationId, user.organizationId)
        )
      )
      .limit(1)

    if (!c) {
      return NextResponse.json({ error: 'Conta a receber não encontrada' }, { status: 404 })
    }

    const valor = body.valor
      ? parseFloat(String(body.valor).replace(',', '.'))
      : parseFloat(String(c.valor))

    const isBeingReceived = body.status === 'recebido' && c.status !== 'recebido'

    const [updated] = await db
      .update(orgReceivables)
      .set({
        serviceOrderId:  body.service_order_id  ?? c.serviceOrderId,
        clientId:        body.client_id         ?? c.clientId,
        categoryId:      body.category_id       ?? c.categoryId,
        paymentMethodId: body.payment_method_id ?? c.paymentMethodId,
        descricao:       body.descricao         ?? c.descricao,
        valor:           String(valor),
        dataVencimento:  toDateStr(body.data_vencimento  ?? c.dataVencimento)  ?? c.dataVencimento,
        dataRecebimento: toDateStr(body.data_recebimento ?? c.dataRecebimento),
        status:          body.status            ?? c.status,
        observacoes:     body.observacoes       ?? c.observacoes,
        updatedAt:       new Date(),
      })
      .where(
        and(
          eq(orgReceivables.id, id),
          eq(orgReceivables.organizationId, user.organizationId)
        )
      )
      .returning()

    if (isBeingReceived) {
      const today = new Date().toISOString().split('T')[0]
      const dataRecebimento = toDateStr(body.data_recebimento) ?? today

      await db.insert(orgTransactions).values({
        organizationId:  user.organizationId,
        tipo:            'entrada',
        descricao:       body.descricao         ?? c.descricao,
        valor:           String(valor),
        dataTransacao:   dataRecebimento,
        receivableId:    id,
        paymentMethodId: body.payment_method_id ?? c.paymentMethodId,
        categoryId:      body.category_id       ?? c.categoryId,
        observacoes:     'Recebimento de conta a receber',
      })

      if (c.serviceOrderId) {
        await db
          .update(orgServiceOrders)
          .set({
            valorPago: drizzleSql`COALESCE(${orgServiceOrders.valorPago}, 0) + ${String(valor)}`,
            statusPagamento: drizzleSql`
              CASE
                WHEN COALESCE(${orgServiceOrders.valorPago}, 0) + ${String(valor)} >= ${orgServiceOrders.valorTotal} THEN 'pago'
                WHEN COALESCE(${orgServiceOrders.valorPago}, 0) + ${String(valor)} > 0 THEN 'parcial'
                ELSE 'pendente'
              END
            `,
          })
          .where(eq(orgServiceOrders.id, c.serviceOrderId))
      }
    }

    return NextResponse.json({
      id:               updated.id,
      organization_id:  updated.organizationId,
      service_order_id: updated.serviceOrderId,
      client_id:        updated.clientId,
      category_id:      updated.categoryId,
      payment_method_id: updated.paymentMethodId,
      descricao:        updated.descricao,
      valor:            updated.valor,
      data_vencimento:  updated.dataVencimento,
      data_recebimento: updated.dataRecebimento,
      status:           updated.status,
      observacoes:      updated.observacoes,
      created_at:       updated.createdAt,
      updated_at:       updated.updatedAt,
    })
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    }
    if ((error as Error).message === 'SUSPENDED') {
      return NextResponse.json({ error: 'Conta suspensa' }, { status: 403 })
    }
    if ((error as Error).message === 'FORBIDDEN') {
      return NextResponse.json({ error: 'Recurso disponível apenas no plano pago' }, { status: 403 })
    }
    logServerError('[PUT /api/financial/receivables/:id]', error); console.error('[PUT /api/financial/receivables/:id]', error)
    return NextResponse.json({ error: 'Erro interno', details: (error as Error).message }, { status: 500 })
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  let organizationId: string | undefined
  try {
    const user = await requireAuth()
    assertPermission(user, 'financeiro')
    organizationId = user.organizationId
    await requireProPlan(user.organizationId)
    const { id } = await params

    // SELECT de verificação + log + exclusão (e eventual reversão do
    // valor_pago da OS) na mesma transação — evita tanto a corrida de
    // exclusões concorrentes quanto gravar um log para um delete que falhou
    const rec = await db.transaction(async (tx) => {
      const [rec] = await tx
        .select({
          id:            orgReceivables.id,
          serviceOrderId: orgReceivables.serviceOrderId,
          descricao:     orgReceivables.descricao,
          valor:         orgReceivables.valor,
          status:        orgReceivables.status,
          dataVencimento: orgReceivables.dataVencimento,
        })
        .from(orgReceivables)
        .where(
          and(
            eq(orgReceivables.id, id),
            eq(orgReceivables.organizationId, user.organizationId)
          )
        )
        .limit(1)

      if (!rec) return null

      await tx.insert(orgDeletionLog).values({
        organizationId: user.organizationId,
        userId:         user.id,
        userEmail:      user.email,
        resourceType:   'receivable',
        resourceId:     rec.id,
        snapshot: {
          descricao:      rec.descricao,
          valor:          rec.valor,
          status:         rec.status,
          dataVencimento: rec.dataVencimento,
        },
      })

      await tx
        .delete(orgReceivables)
        .where(
          and(
            eq(orgReceivables.id, id),
            eq(orgReceivables.organizationId, user.organizationId)
          )
        )

      // If receivable was received and linked to a service order, restore valor_pago
      if (rec.serviceOrderId && rec.status === 'recebido') {
        const valor = parseFloat(String(rec.valor))
        await tx
          .update(orgServiceOrders)
          .set({
            valorPago: drizzleSql`GREATEST(COALESCE(${orgServiceOrders.valorPago}, 0) - ${String(valor)}, 0)`,
            statusPagamento: drizzleSql`
              CASE
                WHEN GREATEST(COALESCE(${orgServiceOrders.valorPago}, 0) - ${String(valor)}, 0) <= 0 THEN 'pendente'
                WHEN GREATEST(COALESCE(${orgServiceOrders.valorPago}, 0) - ${String(valor)}, 0) < ${orgServiceOrders.valorTotal} THEN 'parcial'
                ELSE 'pago'
              END
            `,
          })
          .where(eq(orgServiceOrders.id, rec.serviceOrderId))
      }

      return rec
    })

    if (!rec) {
      return NextResponse.json({ error: 'Conta a receber não encontrada' }, { status: 404 })
    }

    return new NextResponse(null, { status: 204 })
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    }
    if ((error as Error).message === 'SUSPENDED') {
      return NextResponse.json({ error: 'Conta suspensa' }, { status: 403 })
    }
    if ((error as Error).message === 'FORBIDDEN') {
      return NextResponse.json({ error: 'Recurso disponível apenas no plano pago' }, { status: 403 })
    }
    logServerError('[DELETE /api/financial/receivables/:id]', error, undefined, organizationId); console.error('[DELETE /api/financial/receivables/:id]', error)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}
