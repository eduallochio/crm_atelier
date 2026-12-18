import { NextResponse } from 'next/server'
import { requireMasterFast } from '@/lib/auth/session'
import { db } from '@/lib/db'
import { organizations, orgClients, orgServiceOrders, plans } from '@/lib/db/schema'
import { eq, gte, sql as drizzleSql, count } from 'drizzle-orm'
import { logServerError } from '@/lib/log-error'

export async function GET() {
  try {
    await requireMasterFast()

    const twelveMonthsAgo = new Date()
    twelveMonthsAgo.setMonth(twelveMonthsAgo.getMonth() - 12)

    // Todas as queries em paralelo
    const [planRows, growthResult, distResult, topResultRaw, churnResult, stateResult, noStateResult] = await Promise.all([
      db.select({ slug: plans.slug, price: plans.price })
        .from(plans)
        .where(eq(plans.isActive, true)),

      db.select({
          ym: drizzleSql<string>`TO_CHAR(DATE_TRUNC('month', created_at), 'YYYY-MM')`,
          monthLabel: drizzleSql<string>`TO_CHAR(created_at, 'Mon')`,
          newOrgs: count(),
          proCount: drizzleSql<number>`COUNT(*) FILTER (WHERE plan = 'pro')::int`,
        })
        .from(organizations)
        .where(gte(organizations.createdAt, twelveMonthsAgo))
        .groupBy(
          drizzleSql`DATE_TRUNC('month', created_at)`,
          drizzleSql`TO_CHAR(DATE_TRUNC('month', created_at), 'YYYY-MM')`,
          drizzleSql`TO_CHAR(created_at, 'Mon')`,
        )
        .orderBy(drizzleSql`DATE_TRUNC('month', created_at) ASC`),

      db.select({ plan: organizations.plan, cnt: count() })
        .from(organizations)
        .groupBy(organizations.plan),

      db.execute(drizzleSql`
        SELECT
          o.id,
          o.name,
          o.plan,
          o.subscription_status AS "subscriptionStatus",
          COUNT(DISTINCT c.id)::int  AS "clientsCount",
          COUNT(DISTINCT os.id)::int AS "ordersCount"
        FROM organizations o
        LEFT JOIN org_clients        c  ON c.organization_id  = o.id
        LEFT JOIN org_service_orders os ON os.organization_id = o.id
        GROUP BY o.id, o.name, o.plan, o.subscription_status
        ORDER BY COUNT(DISTINCT c.id) DESC
        LIMIT 10
      `),

      db.select({
          total: count(),
          cancelled: drizzleSql<number>`COUNT(*) FILTER (WHERE subscription_status = 'cancelled')::int`,
        })
        .from(organizations),

      // Distribuição geográfica das organizações por UF — alimenta o mapa
      // do Brasil em BrazilMap. state vem como sigla (SP, RJ...), já no
      // formato esperado pelo componente. Agrupado também por plan pra
      // montar os 3 recortes do toggle (todos/free/pagantes) sem precisar
      // de uma query a mais por recorte.
      db.select({ state: organizations.state, plan: organizations.plan, cnt: count() })
        .from(organizations)
        .where(drizzleSql`${organizations.state} IS NOT NULL AND ${organizations.state} != ''`)
        .groupBy(organizations.state, organizations.plan),

      db.select({ plan: organizations.plan, cnt: count() })
        .from(organizations)
        .where(drizzleSql`${organizations.state} IS NULL OR ${organizations.state} = ''`)
        .groupBy(organizations.plan),
    ])

    const planPrices: Record<string, number> = {}
    for (const p of planRows) planPrices[p.slug] = parseFloat(p.price) || 0

    let prevNewOrgs = 0
    const monthly = growthResult.map((r) => {
      const newOrgs = Number(r.newOrgs)
      const revenue = Number(r.proCount) * (planPrices.pro ?? 0)
      const growth = prevNewOrgs > 0 ? Math.round(((newOrgs - prevNewOrgs) / prevNewOrgs) * 1000) / 10 : 0
      prevNewOrgs = newOrgs
      return {
        month: r.monthLabel,
        users: newOrgs,
        revenue: Math.round(revenue * 100) / 100,
        growth,
      }
    })

    const planDist: Record<string, number> = {}
    for (const r of distResult) planDist[r.plan] = Number(r.cnt)

    // db.execute retorna rows diretamente com postgres-js driver
    const topResult: any[] = Array.isArray(topResultRaw) ? topResultRaw : (topResultRaw as any).rows ?? []
    const topOrgs = topResult.map((r) => ({
      id:            r.id,
      name:          r.name,
      plan:          r.plan,
      revenue:       planPrices[r.plan] ?? 0,
      clients_count: Number(r.clientsCount ?? 0),
      orders_count:  Number(r.ordersCount ?? 0),
      growth:        0,
    }))

    const cr = churnResult[0]
    const churnTotal     = Number(cr.total)
    const churnCancelled = Number(cr.cancelled)
    const churnRate      = churnTotal > 0 ? Math.round((churnCancelled / churnTotal) * 1000) / 10 : 0

    // 3 recortes do toggle do mapa: todos, só free, e "pagantes" (pro +
    // enterprise agrupados — juntos são poucas organizações hoje, fatiar
    // em 4 recortes deixaria o mapa de enterprise quase vazio e pouco útil).
    // 'paid' é só pro/enterprise — plan nulo/desconhecido não entra em
    // nenhum dos dois recortes (mas sempre conta em byStateAll), pra não
    // inflar "Pagantes" silenciosamente caso surja um valor de plano novo.
    const isPaidPlan = (plan: string | null) => plan === 'pro' || plan === 'enterprise'

    const byStateAll:  Record<string, number> = {}
    const byStateFree: Record<string, number> = {}
    const byStatePaid: Record<string, number> = {}
    for (const r of stateResult) {
      if (!r.state) continue
      const cnt = Number(r.cnt)
      byStateAll[r.state] = (byStateAll[r.state] ?? 0) + cnt
      if (r.plan === 'free') {
        byStateFree[r.state] = (byStateFree[r.state] ?? 0) + cnt
      } else if (isPaidPlan(r.plan)) {
        byStatePaid[r.state] = (byStatePaid[r.state] ?? 0) + cnt
      }
    }
    let noStateCountAll = 0, noStateCountFree = 0, noStateCountPaid = 0
    for (const r of noStateResult) {
      const cnt = Number(r.cnt)
      noStateCountAll += cnt
      if (r.plan === 'free') noStateCountFree += cnt
      else if (isPaidPlan(r.plan)) noStateCountPaid += cnt
    }

    return NextResponse.json({
      monthly,
      planDistribution: planDist,
      churn: {
        rate:      churnRate,
        cancelled: churnCancelled,
        total:     churnTotal,
        trend:     'down' as const,
        reasons:   [
          { reason: 'Sem uso ativo', count: churnCancelled, percentage: churnCancelled > 0 ? 100 : 0 },
        ],
      },
      topOrgs,
      byState:     byStateAll,
      byStateFree,
      byStatePaid,
      noStateCount:     noStateCountAll,
      noStateCountFree,
      noStateCountPaid,
    })
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED' || (error as Error).message === 'FORBIDDEN') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 403 })
    }
    logServerError('[GET /api/admin/analytics]', error); console.error('[GET /api/admin/analytics]', error)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}
