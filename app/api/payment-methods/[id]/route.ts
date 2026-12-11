import { NextResponse } from 'next/server'
import { requireAuth, assertPermission } from '@/lib/auth/session'
import { db } from '@/lib/db'
import { orgPaymentMethods } from '@/lib/db/schema'
import { and, eq } from 'drizzle-orm'
import { logServerError } from '@/lib/log-error'

function mapRow(row: typeof orgPaymentMethods.$inferSelect) {
  return {
    id:              row.id,
    organization_id: row.organizationId,
    name:            row.nome,
    code:            row.tipo ?? '',
    enabled:         row.ativo,
    display_order:   row.sortOrder,
    created_at:      row.createdAt,
  }
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  let organizationId: string | undefined
  try {
    const user = await requireAuth()
    organizationId = user.organizationId
    assertPermission(user, 'ordens_servico')
    const body = await request.json()
    const { id } = await params

    // body.code só vem no payload quando o chamador realmente quer alterar o
    // tipo — o formulário de edição em financial-settings-form.tsx não envia
    // esse campo (só nome/cor/enabled), então `tipo: body.code ?? null`
    // zerava o valor existente a cada edição. `code` é usado como o `value`
    // do <option> no select de forma de pagamento (order-payment-dialog.tsx);
    // ficar null quebrava a seleção pra qualquer organização que editasse um
    // método já criado — bug real encontrado após relato de "não dá pra
    // selecionar a forma de pagamento" na organização Ateliê Nil Modas.
    // Mesmo problema do tipo (comentado acima) se aplicava a ativo/sortOrder:
    // ausente no body não deveria significar "resetar para o padrão"
    // (true / 0), e sim "não mudar" — o formulário de edição só envia
    // nome/cor/enabled, nunca display_order, então sortOrder sempre zerava.
    const updated = await db
      .update(orgPaymentMethods)
      .set({
        nome:      body.name      ?? undefined,
        tipo:      body.code          !== undefined ? body.code : undefined,
        ativo:     body.enabled       !== undefined ? !!body.enabled : undefined,
        sortOrder: body.display_order !== undefined ? Number(body.display_order) : undefined,
      })
      .where(
        and(
          eq(orgPaymentMethods.id, id),
          eq(orgPaymentMethods.organizationId, user.organizationId)
        )
      )
      .returning()

    if (updated.length === 0) {
      return NextResponse.json({ error: 'Não encontrado' }, { status: 404 })
    }

    return NextResponse.json(mapRow(updated[0]))
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    }
    if ((error as Error).message === 'SUSPENDED')
      return NextResponse.json({ error: 'Conta suspensa' }, { status: 403 })
    if ((error as Error).message === 'FORBIDDEN')
      return NextResponse.json({ error: 'Acesso negado' }, { status: 403 })
    logServerError('[PUT /api/payment-methods/:id]', error, undefined, organizationId); console.error('[PUT /api/payment-methods/:id]', error)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  let organizationId: string | undefined
  try {
    const user = await requireAuth()
    organizationId = user.organizationId
    assertPermission(user, 'ordens_servico')
    const { id } = await params

    await db
      .delete(orgPaymentMethods)
      .where(
        and(
          eq(orgPaymentMethods.id, id),
          eq(orgPaymentMethods.organizationId, user.organizationId)
        )
      )

    return new NextResponse(null, { status: 204 })
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    }
    if ((error as Error).message === 'SUSPENDED')
      return NextResponse.json({ error: 'Conta suspensa' }, { status: 403 })
    if ((error as Error).message === 'FORBIDDEN')
      return NextResponse.json({ error: 'Acesso negado' }, { status: 403 })
    // FK com onDelete: 'no action' — método já usado em movimentos de caixa,
    // transações ou recebíveis não pode ser apagado (preserva o histórico)
    if ((error as Error).message?.includes('foreign key constraint')) {
      return NextResponse.json(
        { error: 'Esta forma de pagamento já foi usada em lançamentos e não pode ser excluída. Desative-a em vez de excluir.' },
        { status: 409 }
      )
    }
    logServerError('[DELETE /api/payment-methods/:id]', error, undefined, organizationId); console.error('[DELETE /api/payment-methods/:id]', error)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}
