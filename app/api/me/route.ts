import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/auth/session'
import { db } from '@/lib/db'
import { organizations, orgServiceOrders, orgPayables, orgReceivables, orgClients } from '@/lib/db/schema'
import { eq, and, count, isNotNull, lt, sql as drizzleSql } from 'drizzle-orm'
import { logServerError } from '@/lib/log-error'
import { canUseCashier } from '@/lib/plan-limits'

export async function GET() {
  let organizationId: string | undefined
  try {
    const user = await requireAuth()
    organizationId = user.organizationId

    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const currentMonth = today.getMonth() + 1

    const [
      orgRows,
      [overdueOrdersRow],
      [overduePayablesRow],
      [overdueReceivablesRow],
      [birthdayRow],
    ] = await Promise.all([
      // Organization name + logo + plan + próxima cobrança
      db
        .select({
          name: organizations.name,
          logoUrl: organizations.logoUrl,
          plan: organizations.plan,
          subscriptionStatus: organizations.subscriptionStatus,
          subscriptionNextDueDate: organizations.subscriptionNextDueDate,
        })
        .from(organizations)
        .where(eq(organizations.id, user.organizationId))
        .limit(1),

      // Overdue service orders (open + past dataPrevista)
      db
        .select({ cnt: count() })
        .from(orgServiceOrders)
        .where(
          and(
            eq(orgServiceOrders.organizationId, user.organizationId),
            drizzleSql`${orgServiceOrders.status} IN ('pendente', 'em_andamento')`,
            isNotNull(orgServiceOrders.dataPrevista),
            lt(orgServiceOrders.dataPrevista, today.toISOString().slice(0, 10))
          )
        ),

      // Overdue payables (pendente + past dataVencimento)
      db
        .select({ cnt: count() })
        .from(orgPayables)
        .where(
          and(
            eq(orgPayables.organizationId, user.organizationId),
            eq(orgPayables.status, 'pendente'),
            lt(orgPayables.dataVencimento, today.toISOString().slice(0, 10))
          )
        ),

      // Overdue receivables (pendente + past dataVencimento)
      db
        .select({ cnt: count() })
        .from(orgReceivables)
        .where(
          and(
            eq(orgReceivables.organizationId, user.organizationId),
            eq(orgReceivables.status, 'pendente'),
            lt(orgReceivables.dataVencimento, today.toISOString().slice(0, 10))
          )
        ),

      // Birthdays this month
      db
        .select({ cnt: count() })
        .from(orgClients)
        .where(
          and(
            eq(orgClients.organizationId, user.organizationId),
            isNotNull(orgClients.dataNascimento),
            drizzleSql`EXTRACT(MONTH FROM ${orgClients.dataNascimento}) = ${currentMonth}`
          )
        ),
    ])

    const org = orgRows[0]
    const overdueOrders      = Number(overdueOrdersRow?.cnt ?? 0)
    const overduePayables    = Number(overduePayablesRow?.cnt ?? 0)
    const overdueReceivables = Number(overdueReceivablesRow?.cnt ?? 0)
    const birthdays          = Number(birthdayRow?.cnt ?? 0)

    const response = NextResponse.json({
      name: user.name,
      email: user.email,
      isMaster: user.isMaster,
      isOwner: user.isOwner,
      permissions: user.permissions,
      organizationName: org?.name ?? 'Meu Atelier',
      logoUrl: org?.logoUrl ?? null,
      plan: org?.plan ?? 'free',
      subscriptionStatus: org?.subscriptionStatus ?? null,
      subscriptionNextDueDate: org?.subscriptionNextDueDate ?? null,
      // true para quem já é Pro/enterprise E para orgs Free com exceção
      // pontual de Caixa (ver FREE_CASHIER_EXCEPTIONS) — dashboard usa isso
      // em vez de checar plan === 'pro' diretamente para decidir se mostra
      // o card de Caixa
      canUseCashier: canUseCashier(user.organizationId, org?.plan ?? 'free'),
      badges: {
        '/clientes': birthdays,
      },
      alerts: {
        '/ordens-servico':     overdueOrders,
        '/financeiro':         overduePayables + overdueReceivables,
        '/financeiro/pagar':   overduePayables,
        '/financeiro/receber': overdueReceivables,
      },
    })

    // Cache privado por 60s — evita 5 queries ao banco por navegação. Durante
    // impersonation, NÃO cacheia: o navegador trataria /api/me como a mesma
    // URL para organizações/usuários diferentes, servindo a resposta de quem
    // o admin impersonou antes mesmo depois de trocar de organização (o
    // cookie já muda corretamente no servidor — o problema era só o cache
    // HTTP do navegador ignorando essa troca por até 60s)
    response.headers.set(
      'Cache-Control',
      user.impersonating ? 'no-store' : 'private, max-age=60, stale-while-revalidate=30'
    )
    return response
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    }
    if ((error as Error).message === 'SUSPENDED') {
      return NextResponse.json({ error: 'Conta suspensa' }, { status: 403 })
    }
    logServerError('[GET /api/me]', error, undefined, organizationId); console.error('[GET /api/me]', error)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}
