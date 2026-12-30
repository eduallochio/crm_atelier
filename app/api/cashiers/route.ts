import { NextResponse } from 'next/server'
import { requireAuth, assertPermission } from '@/lib/auth/session'
import { db } from '@/lib/db'
import { orgCashiers } from '@/lib/db/schema'
import { eq, asc, sql } from 'drizzle-orm'
import { logServerError } from '@/lib/log-error'
import { requireCashierAccess } from '@/lib/plan-limits'

export async function GET() {
  let organizationId: string | undefined
  try {
    const user = await requireAuth()
    organizationId = user.organizationId
    assertPermission(user, 'financeiro')
    await requireCashierAccess(user.organizationId)

    const rows = await db
      .select()
      .from(orgCashiers)
      .where(eq(orgCashiers.organizationId, user.organizationId))
      .orderBy(asc(orgCashiers.nome))

    return NextResponse.json(rows.map(r => ({
      id:              r.id,
      organization_id: r.organizationId,
      nome:            r.nome,
      descricao:       r.descricao,
      chave_pix:       r.chavePix ?? null,
      ativo:           r.ativo,
      is_default:      r.isDefault,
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
    logServerError('[GET /api/cashiers]', error, undefined, organizationId); console.error('[GET /api/cashiers]', error)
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

    // Primeiro caixa da organização nasce como padrão automaticamente —
    // sem isso, o lançamento automático de OS não tem onde cair
    const [{ count }] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(orgCashiers)
      .where(eq(orgCashiers.organizationId, user.organizationId))
    const isFirstCashier = count === 0
    const wantsDefault = body.is_default === true || isFirstCashier

    const row = await db.transaction(async (tx) => {
      if (wantsDefault) {
        await tx
          .update(orgCashiers)
          .set({ isDefault: false })
          .where(eq(orgCashiers.organizationId, user.organizationId))
      }

      try {
        const [inserted] = await tx
          .insert(orgCashiers)
          .values({
            organizationId: user.organizationId,
            nome:      body.nome,
            descricao: body.descricao ?? null,
            chavePix:  body.chave_pix || null,
            ativo:     body.ativo !== false,
            isDefault: wantsDefault,
          })
          .returning()

        return inserted
      } catch (insertError) {
        // Duas criações de caixa em paralelo (ex.: duplo clique) podem ambas
        // passar pelo UPDATE acima antes de qualquer INSERT completar — a
        // unique constraint no banco (idx_cashiers_one_default_per_org) pega
        // essa corrida; aqui só insere sem padrão em vez de devolver 500
        if ((insertError as { code?: string }).code === '23505') {
          const [inserted] = await tx
            .insert(orgCashiers)
            .values({
              organizationId: user.organizationId,
              nome:      body.nome,
              descricao: body.descricao ?? null,
              chavePix:  body.chave_pix || null,
              ativo:     body.ativo !== false,
              isDefault: false,
            })
            .returning()
          return inserted
        }
        throw insertError
      }
    })

    return NextResponse.json({
      id:              row.id,
      organization_id: row.organizationId,
      nome:            row.nome,
      descricao:       row.descricao,
      chave_pix:       row.chavePix ?? null,
      ativo:           row.ativo,
      is_default:      row.isDefault,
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
    logServerError('[POST /api/cashiers]', error, undefined, organizationId); console.error('[POST /api/cashiers]', error)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}
