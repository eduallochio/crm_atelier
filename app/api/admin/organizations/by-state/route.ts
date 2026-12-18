import { NextResponse } from 'next/server'
import { requireMasterFast } from '@/lib/auth/session'
import { db } from '@/lib/db'
import { organizations } from '@/lib/db/schema'
import { and, asc, eq, or } from 'drizzle-orm'
import { logServerError } from '@/lib/log-error'

// Lista leve de organizações de uma UF, usada pelo popover do mapa em
// /admin/analytics (BrazilMap) — não reaproveita a rota GET /api/admin/organizations
// porque aquela traz ~15 campos agregados por organização (custosa demais
// pra um popover que só precisa de nome/plano).
export async function GET(request: Request) {
  try {
    await requireMasterFast()

    const { searchParams } = new URL(request.url)
    const uf = searchParams.get('uf')?.toUpperCase()
    // Só 'free'/'paid' filtram; qualquer outro valor (incluindo 'all' ou
    // ausente) cai sem filtro de plano — comportamento esperado, não
    // validado estritamente porque o único chamador (BrazilMap) sempre
    // manda um desses 3 valores.
    const plan = searchParams.get('plan')
    if (!uf) return NextResponse.json({ error: 'uf é obrigatório' }, { status: 400 })

    const planCondition =
      plan === 'free' ? eq(organizations.plan, 'free')
      : plan === 'paid' ? or(eq(organizations.plan, 'pro'), eq(organizations.plan, 'enterprise'))
      : undefined

    const rows = await db
      .select({ id: organizations.id, name: organizations.name, plan: organizations.plan })
      .from(organizations)
      .where(planCondition ? and(eq(organizations.state, uf), planCondition) : eq(organizations.state, uf))
      .orderBy(asc(organizations.name))

    return NextResponse.json(rows)
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED' || (error as Error).message === 'FORBIDDEN') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 403 })
    }
    logServerError('[GET /api/admin/organizations/by-state]', error); console.error('[GET /api/admin/organizations/by-state]', error)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}
