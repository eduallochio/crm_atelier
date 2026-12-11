import { NextResponse } from 'next/server'
import { requireAuth, assertPermission } from '@/lib/auth/session'
import { db } from '@/lib/db'
import { orgFinancialCategories } from '@/lib/db/schema'
import { eq, and, asc } from 'drizzle-orm'
import { logServerError } from '@/lib/log-error'
import { requireProPlan } from '@/lib/plan-limits'

export async function GET() {
  let organizationId: string | undefined
  try {
    const user = await requireAuth()
    organizationId = user.organizationId
    assertPermission(user, 'financeiro')
    await requireProPlan(user.organizationId)

    const rows = await db
      .select()
      .from(orgFinancialCategories)
      .where(eq(orgFinancialCategories.organizationId, user.organizationId))
      .orderBy(asc(orgFinancialCategories.tipo), asc(orgFinancialCategories.nome))

    return NextResponse.json(rows.map(r => ({
      id:              r.id,
      organization_id: r.organizationId,
      nome:            r.nome,
      tipo:            r.tipo,
      cor:             r.cor,
      descricao:       r.descricao,
      ativo:           r.ativo,
      created_at:      r.createdAt,
      updated_at:      r.updatedAt,
    })))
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
    logServerError('[GET /api/financial/categories]', error, undefined, organizationId); console.error('[GET /api/financial/categories]', error)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  let organizationId: string | undefined
  try {
    const user = await requireAuth()
    organizationId = user.organizationId
    assertPermission(user, 'financeiro')
    await requireProPlan(user.organizationId)
    const body = await request.json()

    const [row] = await db
      .insert(orgFinancialCategories)
      .values({
        organizationId: user.organizationId,
        nome:           body.nome,
        tipo:           body.tipo,
        cor:            body.cor || null,
        descricao:      body.descricao || null,
        ativo:          body.ativo !== false,
      })
      .returning()

    return NextResponse.json({
      id:              row.id,
      organization_id: row.organizationId,
      nome:            row.nome,
      tipo:            row.tipo,
      cor:             row.cor,
      descricao:       row.descricao,
      ativo:           row.ativo,
      created_at:      row.createdAt,
      updated_at:      row.updatedAt,
    }, { status: 201 })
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
    logServerError('[POST /api/financial/categories]', error, undefined, organizationId); console.error('[POST /api/financial/categories]', error)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}
