import { NextResponse } from 'next/server'
import { requireAuth, assertPermission } from '@/lib/auth/session'
import { db } from '@/lib/db'
import {
  orgServiceOrders,
  orgCashierSessions,
  orgCashierMovements,
  orgCashiers,
  orgPaymentMethods,
} from '@/lib/db/schema'
import { eq, and, isNull, desc } from 'drizzle-orm'
import { logServerError } from '@/lib/log-error'

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  let organizationId: string | undefined
  try {
    const user = await requireAuth()
    assertPermission(user, 'ordens_servico')
    organizationId = user.organizationId
    const { id } = await params

    // Verificar que a OS pertence à organização e está paga
    const [order] = await db
      .select({
        id: orgServiceOrders.id,
        numero: orgServiceOrders.numero,
        valorTotal: orgServiceOrders.valorTotal,
        valorEntrada: orgServiceOrders.valorEntrada,
        statusPagamento: orgServiceOrders.statusPagamento,
        formaPagamento: orgServiceOrders.formaPagamento,
      })
      .from(orgServiceOrders)
      .where(and(
        eq(orgServiceOrders.id, id),
        eq(orgServiceOrders.organizationId, user.organizationId),
      ))
      .limit(1)

    if (!order) {
      return NextResponse.json({ error: 'OS não encontrada' }, { status: 404 })
    }

    if (order.statusPagamento !== 'pago') {
      return NextResponse.json({ error: 'OS ainda não foi marcada como paga' }, { status: 422 })
    }

    // Verificar se a quitação desta OS já foi lançada — 'ordem_servico' é o
    // tipo usado aqui; o sinal lançado na criação da OS (ver POST
    // /api/orders) usa 'ordem_servico_entrada', um lançamento diferente, que
    // não deve bloquear o lançamento do saldo restante
    const [existingMovement] = await db
      .select({ id: orgCashierMovements.id })
      .from(orgCashierMovements)
      .where(and(
        eq(orgCashierMovements.organizationId, user.organizationId),
        eq(orgCashierMovements.referenciaId, id),
        eq(orgCashierMovements.referenciaTipo, 'ordem_servico'),
      ))
      .limit(1)

    if (existingMovement) {
      return NextResponse.json({ error: 'Esta OS já foi lançada no caixa' }, { status: 409 })
    }

    // Buscar sessão de caixa aberta — prioriza o caixa marcado como padrão,
    // com fallback para a sessão aberta mais antiga se o padrão não tiver uma
    const [openSession] = await db
      .select({ id: orgCashierSessions.id })
      .from(orgCashierSessions)
      .leftJoin(orgCashiers, eq(orgCashiers.id, orgCashierSessions.caixaId))
      .where(and(
        eq(orgCashierSessions.organizationId, user.organizationId),
        eq(orgCashierSessions.status, 'aberto'),
        isNull(orgCashierSessions.dataFechamento),
      ))
      .orderBy(desc(orgCashiers.isDefault), orgCashierSessions.dataAbertura)
      .limit(1)

    if (!openSession) {
      return NextResponse.json({ error: 'Nenhum caixa aberto encontrado' }, { status: 422 })
    }

    const descricao = `OS #${String(order.numero ?? 0).padStart(6, '0')}${order.formaPagamento ? ` — ${order.formaPagamento}` : ''}`

    // Lança só o saldo que ainda não entrou no caixa — a entrada já foi
    // registrada separadamente na criação da OS, lançar o valorTotal aqui
    // duplicaria esse valor
    const valorLancar = Math.max(0, Number(order.valorTotal ?? 0) - Number(order.valorEntrada ?? 0))

    let paymentMethodId: string | null = null
    if (order.formaPagamento) {
      const [pm] = await db
        .select({ id: orgPaymentMethods.id })
        .from(orgPaymentMethods)
        .where(and(
          eq(orgPaymentMethods.organizationId, user.organizationId),
          eq(orgPaymentMethods.tipo, order.formaPagamento)
        ))
        .limit(1)
      paymentMethodId = pm?.id ?? null
    }

    const [movement] = await db
      .insert(orgCashierMovements)
      .values({
        organizationId:    user.organizationId,
        sessaoId:          openSession.id,
        tipo:              'entrada',
        descricao,
        valor:              String(valorLancar),
        referenciaId:       id,
        referenciaTipo:     'ordem_servico',
        metodoPagamentoId:  paymentMethodId,
        usuarioId:          user.id,
      })
      .returning()

    return NextResponse.json({ movement, sessaoId: openSession.id }, { status: 201 })
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    }
    if ((error as Error).message === 'SUSPENDED')
      return NextResponse.json({ error: 'Conta suspensa' }, { status: 403 })
    if ((error as Error).message === 'FORBIDDEN')
      return NextResponse.json({ error: 'Acesso negado' }, { status: 403 })
    logServerError('[POST /api/orders/[id]/register-cashier]', error, undefined, organizationId)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}
