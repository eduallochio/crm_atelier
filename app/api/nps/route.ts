import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/auth/session'
import { db } from '@/lib/db'
import { npsResponses, organizations, orgClients, orgServiceOrders } from '@/lib/db/schema'
import { eq, and, sql } from 'drizzle-orm'
import { logServerError } from '@/lib/log-error'

const MIN_ACCOUNT_AGE_DAYS = 14

export async function GET() {
  let organizationId: string | undefined
  try {
    const user = await requireAuth()
    organizationId = user.organizationId

    const [existing] = await db
      .select({
        score:     npsResponses.score,
        comment:   npsResponses.comment,
        dismissed: npsResponses.dismissed,
        createdAt: npsResponses.createdAt,
      })
      .from(npsResponses)
      .where(eq(npsResponses.userId, user.id))
      .limit(1)

    if (existing) {
      return NextResponse.json({
        eligible: false,
        response: existing.dismissed ? null : {
          score: existing.score,
          comment: existing.comment,
          created_at: existing.createdAt,
        },
      })
    }

    // Admin vendo a org de outra pessoa não deve ser convidado a avaliar o
    // sistema em nome dela
    if (user.impersonating) {
      return NextResponse.json({ eligible: false, response: null })
    }

    const [org] = await db
      .select({
        createdAt: organizations.createdAt,
        clientes: sql<number>`(select count(*) from ${orgClients} where ${orgClients.organizationId} = ${organizations.id})`,
        ordens:   sql<number>`(select count(*) from ${orgServiceOrders} where ${orgServiceOrders.organizationId} = ${organizations.id})`,
      })
      .from(organizations)
      .where(eq(organizations.id, user.organizationId))
      .limit(1)

    const cutoff = Date.now() - MIN_ACCOUNT_AGE_DAYS * 24 * 60 * 60 * 1000
    const oldEnough = !!org?.createdAt && new Date(org.createdAt).getTime() < cutoff
    const hasActivity = Number(org?.clientes ?? 0) > 0 || Number(org?.ordens ?? 0) > 0

    return NextResponse.json({ eligible: oldEnough && hasActivity, response: null })
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    }
    if ((error as Error).message === 'SUSPENDED') {
      return NextResponse.json({ error: 'Conta suspensa' }, { status: 403 })
    }
    logServerError('[GET /api/nps]', error, undefined, organizationId)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  let organizationId: string | undefined
  try {
    const user = await requireAuth()
    organizationId = user.organizationId
    if (user.impersonating) {
      return NextResponse.json({ error: 'Não disponível durante impersonation' }, { status: 403 })
    }
    const body = await request.json()

    const [existing] = await db
      .select({ id: npsResponses.id })
      .from(npsResponses)
      .where(eq(npsResponses.userId, user.id))
      .limit(1)

    if (existing) {
      return NextResponse.json({ error: 'Você já respondeu esta avaliação' }, { status: 409 })
    }

    const dismissed = body.dismissed === true
    const score = dismissed ? null : Number(body.score)

    if (!dismissed && (!Number.isFinite(score) || score! < 0 || score! > 10)) {
      return NextResponse.json({ error: 'Nota deve ser de 0 a 10' }, { status: 400 })
    }

    await db.insert(npsResponses).values({
      organizationId: user.organizationId,
      userId:         user.id,
      score,
      comment:        dismissed ? null : (body.comment || null),
      dismissed,
    })

    return NextResponse.json({ success: true }, { status: 201 })
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    }
    if ((error as Error).message === 'SUSPENDED') {
      return NextResponse.json({ error: 'Conta suspensa' }, { status: 403 })
    }
    logServerError('[POST /api/nps]', error, undefined, organizationId)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}
