import { NextResponse } from 'next/server'
import { requireAuth, assertPermission } from '@/lib/auth/session'
import { db } from '@/lib/db'
import { orgCashierSessions, orgCashiers } from '@/lib/db/schema'
import { eq, and, desc, isNull } from 'drizzle-orm'
import { logServerError } from '@/lib/log-error'
import { requireCashierAccess } from '@/lib/plan-limits'

export async function GET(request: Request) {
  let organizationId: string | undefined
  try {
    const user = await requireAuth()
    organizationId = user.organizationId
    assertPermission(user, 'financeiro')
    await requireCashierAccess(user.organizationId)
    const { searchParams } = new URL(request.url)
    const caixaId = searchParams.get('caixa_id')
    const status = searchParams.get('status')

    const conditions = [eq(orgCashierSessions.organizationId, user.organizationId)]
    if (caixaId) conditions.push(eq(orgCashierSessions.caixaId, caixaId))
    if (status) conditions.push(eq(orgCashierSessions.status, status))

    const rows = await db
      .select({
        id: orgCashierSessions.id,
        organizationId: orgCashierSessions.organizationId,
        caixaId: orgCashierSessions.caixaId,
        usuarioAberturaId: orgCashierSessions.usuarioAberturaId,
        dataAbertura: orgCashierSessions.dataAbertura,
        dataFechamento: orgCashierSessions.dataFechamento,
        saldoInicial: orgCashierSessions.saldoInicial,
        saldoReal: orgCashierSessions.saldoReal,
        saldoEsperado: orgCashierSessions.saldoEsperado,
        diferenca: orgCashierSessions.diferenca,
        status: orgCashierSessions.status,
        observacoesAbertura: orgCashierSessions.observacoesAbertura,
        observacoesFechamento: orgCashierSessions.observacoesFechamento,
        createdAt: orgCashierSessions.createdAt,
        updatedAt: orgCashierSessions.updatedAt,
        caixa_nome: orgCashiers.nome,
      })
      .from(orgCashierSessions)
      .leftJoin(orgCashiers, eq(orgCashiers.id, orgCashierSessions.caixaId))
      .where(and(...conditions))
      .orderBy(desc(orgCashierSessions.dataAbertura))

    // snake_case para bater com o formato de GET /api/cashiers/sessions/[id] --
    // componentes como cash-drawer.tsx leem session.saldo_inicial (não
    // saldoInicial) e, sem essa conversão, caem silenciosamente em 0
    const mapped = rows.map((r) => ({
      id:                    r.id,
      organization_id:       r.organizationId,
      caixa_id:              r.caixaId,
      usuario_abertura_id:   r.usuarioAberturaId,
      data_abertura:         r.dataAbertura,
      data_fechamento:       r.dataFechamento,
      saldo_inicial:         r.saldoInicial,
      saldo_real:            r.saldoReal,
      saldo_esperado:        r.saldoEsperado,
      diferenca:             r.diferenca,
      status:                r.status,
      observacoes_abertura:  r.observacoesAbertura,
      observacoes_fechamento: r.observacoesFechamento,
      created_at:            r.createdAt,
      updated_at:            r.updatedAt,
      org_cashiers:          { nome: r.caixa_nome },
    }))

    return NextResponse.json(mapped)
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
    logServerError('[GET /api/cashiers/sessions]', error, undefined, organizationId); console.error('[GET /api/cashiers/sessions]', error)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  let organizationId: string | undefined
  try {
    const user = await requireAuth()
    organizationId = user.organizationId
    assertPermission(user, 'financeiro')
    await requireCashierAccess(user.organizationId)
    const body = await request.json()

    // Se já existe sessão aberta para este caixa, retorna ela sem criar outra
    const [existing] = await db
      .select()
      .from(orgCashierSessions)
      .where(and(
        eq(orgCashierSessions.organizationId, user.organizationId),
        eq(orgCashierSessions.caixaId, body.caixa_id),
        eq(orgCashierSessions.status, 'aberto'),
        isNull(orgCashierSessions.dataFechamento),
      ))
      .limit(1)

    if (existing) {
      return NextResponse.json({ ...existing, already_open: true }, { status: 200 })
    }

    try {
      const [row] = await db
        .insert(orgCashierSessions)
        .values({
          organizationId: user.organizationId,
          caixaId: body.caixa_id,
          usuarioAberturaId: user.id ?? null,
          saldoInicial: String(body.saldo_inicial ?? 0),
          status: 'aberto',
          observacoesAbertura: body.observacoes_abertura ?? null,
        })
        .returning()

      return NextResponse.json(row, { status: 201 })
    } catch (insertError) {
      // Duas aberturas do mesmo caixa em paralelo passam ambas pelo SELECT
      // acima antes de qualquer INSERT completar — a unique constraint no
      // banco (idx_cashier_sessions_one_open_per_cashier) pega essa corrida;
      // aqui só devolvemos a sessão que já ficou aberta, igual ao caminho normal
      if ((insertError as { code?: string }).code === '23505') {
        const [already] = await db
          .select()
          .from(orgCashierSessions)
          .where(and(
            eq(orgCashierSessions.organizationId, user.organizationId),
            eq(orgCashierSessions.caixaId, body.caixa_id),
            eq(orgCashierSessions.status, 'aberto'),
          ))
          .limit(1)
        if (already) {
          return NextResponse.json({ ...already, already_open: true }, { status: 200 })
        }
      }
      throw insertError
    }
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
    logServerError('[POST /api/cashiers/sessions]', error, undefined, organizationId); console.error('[POST /api/cashiers/sessions]', error)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}
