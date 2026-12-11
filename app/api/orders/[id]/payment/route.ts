import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { orgServiceOrders, orgTransactions, orgCashierMovements, orgCashierSessions, orgCashiers, orgPaymentMethods } from '@/lib/db/schema'
import { eq, and, desc, isNull } from 'drizzle-orm'
import { requireAuth, assertPermission } from '@/lib/auth/session'
import { logServerError } from '@/lib/log-error'

/**
 * POST /api/orders/[id]/payment → registra um pagamento avulso (adiantamento
 * parcial ou quitação) feito depois que a OS já existe, fora dos dois
 * momentos já cobertos (entrada na criação, quitação na conclusão — ver
 * POST /api/orders e PUT /api/orders/[id]). Só soma valor_pago e recalcula
 * status_pagamento; nunca mexe no status operacional (pendente/em andamento)
 * da OS — pagar 100% aqui não significa que o serviço ficou pronto.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  let organizationId: string | undefined
  try {
    const user = await requireAuth()
    assertPermission(user, 'ordens_servico')
    organizationId = user.organizationId
    const { id } = await params
    const body = await request.json()

    const valor = Number(body.valor)
    if (!Number.isFinite(valor) || valor <= 0) {
      return NextResponse.json({ error: 'Valor deve ser maior que zero' }, { status: 400 })
    }
    if (!body.payment_method_id) {
      return NextResponse.json({ error: 'Forma de pagamento é obrigatória' }, { status: 400 })
    }

    const result = await db.transaction(async (tx) => {
      // valorPago/status lidos dentro da transaction — mesma razão do
      // optimistic lock já usado em [id]/items: evita que um pagamento ou
      // edição concorrente invalide silenciosamente este cálculo
      const [order] = await tx
        .select({
          id:         orgServiceOrders.id,
          numero:     orgServiceOrders.numero,
          valorTotal: orgServiceOrders.valorTotal,
          valorPago:  orgServiceOrders.valorPago,
          status:     orgServiceOrders.status,
        })
        .from(orgServiceOrders)
        .where(and(eq(orgServiceOrders.id, id), eq(orgServiceOrders.organizationId, user.organizationId)))

      if (!order) {
        throw new Error('ORDER_NOT_FOUND')
      }

      // Conclusão já tem seu próprio fluxo de quitação (payment_action em PUT
      // /api/orders/[id]) e cancelamento tem o fluxo de estorno — uma OS
      // fechada não deveria receber pagamento avulso por aqui
      if (order.status === 'concluido' || order.status === 'cancelado') {
        throw new Error('ORDER_NOT_PAYABLE')
      }

      const valorTotal = Number(order.valorTotal)
      const valorPagoAtual = Number(order.valorPago)
      const saldoRestante = valorTotal - valorPagoAtual

      // Tolerância de 1 centavo contra erro de ponto flutuante — sem isso, um
      // saldo "exato" como 0.1 + 0.2 poderia rejeitar um pagamento que quita
      // certinho o valor restante, mesmo sendo válido na prática
      if (valor > saldoRestante + 0.01) {
        throw new Error(`VALUE_EXCEEDS_BALANCE:${valor.toFixed(2)}:${saldoRestante.toFixed(2)}`)
      }

      let paymentMethodId: string | null = null
      let paymentMethodNome: string | null = null
      if (body.payment_method_id) {
        const [pm] = await tx
          .select({ id: orgPaymentMethods.id, nome: orgPaymentMethods.nome })
          .from(orgPaymentMethods)
          .where(and(eq(orgPaymentMethods.id, body.payment_method_id), eq(orgPaymentMethods.organizationId, user.organizationId)))
          .limit(1)
        if (!pm) {
          throw new Error('PAYMENT_METHOD_NOT_FOUND')
        }
        paymentMethodId = pm.id
        paymentMethodNome = pm.nome
      }

      const novoValorPago = valorPagoAtual + valor
      // Mesma derivação já usada no POST de criação e em [id]/items/embalagens/taxa-urgencia
      let statusPagamento: 'pendente' | 'parcial' | 'pago' = 'pendente'
      if (novoValorPago >= valorTotal && valorTotal > 0) {
        statusPagamento = 'pago'
      } else if (novoValorPago > 0) {
        statusPagamento = 'parcial'
      }

      // valorPago no WHERE funciona como optimistic lock — mesmo padrão de
      // [id]/items: se outro pagamento concorrente já mudou valorPago entre a
      // leitura e este UPDATE, a linha não é afetada e a request é rejeitada
      // em vez de sobrescrever/duplicar o valor somado
      const [updatedOrder] = await tx
        .update(orgServiceOrders)
        .set({ valorPago: String(novoValorPago), statusPagamento })
        .where(and(
          eq(orgServiceOrders.id, id),
          eq(orgServiceOrders.organizationId, user.organizationId),
          eq(orgServiceOrders.valorPago, order.valorPago),
        ))
        .returning()

      if (!updatedOrder) {
        throw new Error('CONCURRENT_UPDATE')
      }

      const today = new Date().toISOString().split('T')[0]
      await tx.insert(orgTransactions).values({
        organizationId: user.organizationId,
        tipo:           'entrada',
        descricao:      `Pagamento OS #${String(order.numero).padStart(6, '0')}`,
        valor:          String(valor),
        dataTransacao:  today,
        paymentMethodId,
        serviceOrderId: id,
        observacoes:    body.observacoes || 'Pagamento avulso registrado',
      })

      // Lança na gaveta do caixa físico se houver sessão aberta — mesmo
      // orderBy/critério já usado na entrada (POST /api/orders) e na
      // quitação (PUT /api/orders/[id]). referenciaTipo próprio
      // ('ordem_servico_pagamento_avulso'), distinto de 'ordem_servico' (
      // quitação na conclusão) e 'ordem_servico_entrada' (sinal na criação) —
      // evita colidir com o check de "já lançada" usado no cancelamento/estorno
      // e em unlaunched/route.ts, que são específicos desses dois outros tipos
      const [openSession] = await tx
        .select({ id: orgCashierSessions.id })
        .from(orgCashierSessions)
        .leftJoin(orgCashiers, eq(orgCashiers.id, orgCashierSessions.caixaId))
        .where(and(
          eq(orgCashierSessions.organizationId, user.organizationId),
          eq(orgCashierSessions.status, 'aberto'),
          isNull(orgCashierSessions.dataFechamento),
        ))
        .orderBy(desc(orgCashiers.isDefault), desc(orgCashierSessions.createdAt))
        .limit(1)

      if (openSession) {
        await tx.insert(orgCashierMovements).values({
          organizationId:    user.organizationId,
          sessaoId:          openSession.id,
          tipo:              'entrada',
          descricao:         `Pagamento OS #${String(order.numero).padStart(6, '0')}${paymentMethodNome ? ` — ${paymentMethodNome}` : ''}`,
          valor:             String(valor),
          referenciaId:      id,
          referenciaTipo:    'ordem_servico_pagamento_avulso',
          metodoPagamentoId: paymentMethodId,
          usuarioId:         user.id,
        })
      }

      return updatedOrder
    })

    return NextResponse.json({
      id:               result.id,
      valor_pago:       Number(result.valorPago),
      status_pagamento: result.statusPagamento,
    })
  } catch (error) {
    const message = (error as Error).message
    if (message === 'UNAUTHORIZED')
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    if (message === 'SUSPENDED')
      return NextResponse.json({ error: 'Conta suspensa' }, { status: 403 })
    if (message === 'FORBIDDEN')
      return NextResponse.json({ error: 'Acesso negado' }, { status: 403 })
    if (message === 'ORDER_NOT_FOUND')
      return NextResponse.json({ error: 'Ordem não encontrada' }, { status: 404 })
    if (message === 'ORDER_NOT_PAYABLE')
      return NextResponse.json({ error: 'Não é possível registrar pagamento em uma ordem concluída ou cancelada' }, { status: 409 })
    if (message === 'PAYMENT_METHOD_NOT_FOUND')
      return NextResponse.json({ error: 'Forma de pagamento não encontrada' }, { status: 400 })
    if (message === 'CONCURRENT_UPDATE')
      return NextResponse.json({ error: 'A ordem foi alterada por outra ação. Recarregue e tente novamente.' }, { status: 409 })
    if (message.startsWith('VALUE_EXCEEDS_BALANCE:')) {
      const [, valorInformado, saldo] = message.split(':')
      return NextResponse.json(
        { error: `Valor R$ ${valorInformado} é maior que o saldo em aberto R$ ${saldo}` },
        { status: 400 }
      )
    }
    logServerError('[POST /api/orders/[id]/payment]', error, undefined, organizationId); console.error('[POST /api/orders/[id]/payment]', error)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}
