import { NextResponse } from 'next/server'
import { requireAuth, assertPermission } from '@/lib/auth/session'
import { db } from '@/lib/db'
import { orgPaymentMethods } from '@/lib/db/schema'
import { asc, eq, sql as drizzleSql } from 'drizzle-orm'
import { logServerError } from '@/lib/log-error'

const DEFAULTS = [
  { nome: 'Dinheiro',          tipo: 'dinheiro',       sortOrder: 1 },
  { nome: 'Pix',               tipo: 'pix',            sortOrder: 2 },
  { nome: 'Cartão de Crédito', tipo: 'cartao_credito', sortOrder: 3 },
  { nome: 'Cartão de Débito',  tipo: 'cartao_debito',  sortOrder: 4 },
]

async function seedDefaults(organizationId: string) {
  // ON CONFLICT DO NOTHING (não WHERE NOT EXISTS) — duas requisições concorrentes
  // (ex: StrictMode disparando o GET duas vezes) podem passar pela checagem de
  // count === 0 antes de qualquer uma commitar; o ON CONFLICT usa o índice
  // idx_payment_methods_org_tipo (organization_id, tipo) para tornar isso seguro
  // independente de timing, em vez de confiar numa subquery não-atômica.
  // Esse índice é PARCIAL (WHERE tipo IS NOT NULL) — por isso a cláusula abaixo
  // repete essa condição, senão o Postgres não reconhece a constraint (42P10)
  await db.execute(drizzleSql`
    INSERT INTO org_payment_methods (organization_id, nome, tipo, ativo, sort_order)
    VALUES
      (${organizationId}::uuid, 'Dinheiro',          'dinheiro',       true, 1),
      (${organizationId}::uuid, 'Pix',               'pix',            true, 2),
      (${organizationId}::uuid, 'Cartão de Crédito', 'cartao_credito', true, 3),
      (${organizationId}::uuid, 'Cartão de Débito',  'cartao_debito',  true, 4)
    ON CONFLICT (organization_id, tipo) WHERE tipo IS NOT NULL DO NOTHING
  `)
}

function mapRow(row: typeof orgPaymentMethods.$inferSelect) {
  return {
    id:            row.id,
    organization_id: row.organizationId,
    name:          row.nome,
    code:          row.tipo ?? '',
    enabled:       row.ativo,
    display_order: row.sortOrder,
    created_at:    row.createdAt,
  }
}

export async function GET(request: Request) {
  let organizationId: string | undefined
  try {
    const user = await requireAuth()
    assertPermission(user, 'ordens_servico')
    organizationId = user.organizationId
    const { searchParams } = new URL(request.url)
    const onlyEnabled = searchParams.get('enabled') === 'true'

    // Auto-seed if org has no payment methods
    const countResult = await db
      .select({ cnt: drizzleSql<number>`count(*)` })
      .from(orgPaymentMethods)
      .where(eq(orgPaymentMethods.organizationId, user.organizationId))

    if (Number(countResult[0].cnt) === 0) {
      await seedDefaults(user.organizationId)
    }

    const rows = await db
      .select()
      .from(orgPaymentMethods)
      .where(
        onlyEnabled
          ? drizzleSql`${orgPaymentMethods.organizationId} = ${user.organizationId} AND ${orgPaymentMethods.ativo} = true`
          : eq(orgPaymentMethods.organizationId, user.organizationId)
      )
      .orderBy(asc(orgPaymentMethods.sortOrder), asc(orgPaymentMethods.nome))

    return NextResponse.json(rows.map(mapRow))
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    }
    if ((error as Error).message === 'SUSPENDED') {
      return NextResponse.json({ error: 'Conta suspensa' }, { status: 403 })
    }
    if ((error as Error).message === 'FORBIDDEN')
      return NextResponse.json({ error: 'Acesso negado' }, { status: 403 })
    logServerError('[GET /api/payment-methods]', error, undefined, organizationId); console.error('[GET /api/payment-methods]', error)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  let organizationId: string | undefined
  try {
    const user = await requireAuth()
    assertPermission(user, 'ordens_servico')
    organizationId = user.organizationId
    const body = await request.json()

    const maxOrderResult = await db
      .select({ maxOrder: drizzleSql<number>`coalesce(max(${orgPaymentMethods.sortOrder}), 0)` })
      .from(orgPaymentMethods)
      .where(eq(orgPaymentMethods.organizationId, user.organizationId))

    const nextOrder = Number(maxOrderResult[0].maxOrder) + 1

    const inserted = await db
      .insert(orgPaymentMethods)
      .values({
        organizationId: user.organizationId,
        nome:           body.name,
        tipo:           (body.code || '').toLowerCase().replace(/\s+/g, '_') || null,
        ativo:          body.enabled !== false,
        sortOrder:      nextOrder,
      })
      .returning()

    return NextResponse.json(mapRow(inserted[0]), { status: 201 })
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    }
    if ((error as Error).message === 'SUSPENDED') {
      return NextResponse.json({ error: 'Conta suspensa' }, { status: 403 })
    }
    if ((error as Error).message === 'FORBIDDEN')
      return NextResponse.json({ error: 'Acesso negado' }, { status: 403 })
    logServerError('[POST /api/payment-methods]', error, undefined, organizationId); console.error('[POST /api/payment-methods]', error)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}
