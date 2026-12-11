import { NextResponse } from 'next/server'
import { requireAuth, assertPermission } from '@/lib/auth/session'
import { db } from '@/lib/db'
import { orgProducts, orgProductCategories, organizations } from '@/lib/db/schema'
import { eq, and } from 'drizzle-orm'
import { logServerError } from '@/lib/log-error'
import { hasLifetimeLicense } from '@/lib/plan-limits'

async function checkPlanAndProduct(organizationId: string, productId: string) {
  const [org] = await db
    .select({ plan: organizations.plan, lifetimeLicense: organizations.lifetimeLicense })
    .from(organizations)
    .where(eq(organizations.id, organizationId))
  if (org?.plan === 'free' && !org?.lifetimeLicense && !(await hasLifetimeLicense(organizationId))) {
    throw new Error('FORBIDDEN')
  }

  // leftJoin traz o nome da categoria na mesma query — evita um round-trip
  // extra contra o pooler do Supabase (max: 5 conexões, ver lib/db/index.ts)
  const [product] = await db
    .select({
      id:               orgProducts.id,
      organizationId:   orgProducts.organizationId,
      nome:             orgProducts.nome,
      descricao:        orgProducts.descricao,
      categoryId:       orgProducts.categoryId,
      categoriaNome:    orgProductCategories.nome,
      unidade:          orgProducts.unidade,
      quantidadeAtual:  orgProducts.quantidadeAtual,
      quantidadeMinima: orgProducts.quantidadeMinima,
      precoCusto:       orgProducts.precoCusto,
      codigoBarras:     orgProducts.codigoBarras,
      isEmbalagem:      orgProducts.isEmbalagem,
      ativo:            orgProducts.ativo,
      createdAt:        orgProducts.createdAt,
      updatedAt:        orgProducts.updatedAt,
    })
    .from(orgProducts)
    .leftJoin(orgProductCategories, eq(orgProductCategories.id, orgProducts.categoryId))
    .where(and(eq(orgProducts.id, productId), eq(orgProducts.organizationId, organizationId)))
  if (!product) throw new Error('NOT_FOUND')

  return product
}

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  let organizationId: string | undefined
  try {
    const user = await requireAuth()
    assertPermission(user, 'estoque')
    organizationId = user.organizationId
    const { id } = await params
    const product = await checkPlanAndProduct(user.organizationId, id)
    return NextResponse.json({
      id:               product.id,
      organization_id:  product.organizationId,
      nome:             product.nome,
      descricao:        product.descricao,
      categoria:        product.categoriaNome,
      category_id:      product.categoryId,
      unidade:          product.unidade,
      quantidade_atual: Number(product.quantidadeAtual ?? 0),
      quantidade_minima: Number(product.quantidadeMinima ?? 0),
      preco_custo:      product.precoCusto != null ? Number(product.precoCusto) : null,
      codigo_barras:    product.codigoBarras,
      is_embalagem:     product.isEmbalagem,
      ativo:            product.ativo,
      created_at:       product.createdAt,
      updated_at:       product.updatedAt,
    })
  } catch (error) {
    const msg = (error as Error).message
    if (msg === 'UNAUTHORIZED') return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    if (msg === 'FORBIDDEN') return NextResponse.json({ error: 'Acesso negado' }, { status: 403 })
    if (msg === 'NOT_FOUND') return NextResponse.json({ error: 'Não encontrado' }, { status: 404 })
    logServerError('[GET /api/inventory/products/[id]]', error, undefined, organizationId); console.error('[GET /api/inventory/products/[id]]', error)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  let organizationId: string | undefined
  try {
    const user = await requireAuth()
    assertPermission(user, 'estoque')
    organizationId = user.organizationId
    const { id } = await params
    await checkPlanAndProduct(user.organizationId, id)

    const body = await request.json()
    const {
      nome,
      descricao,
      category_id: categoryId,
      unidade,
      quantidade_minima: quantidadeMinima,
      preco_custo: precoCusto,
      codigo_barras: codigoBarras,
      is_embalagem: isEmbalagem,
      ativo,
    } = body

    // Valida que a categoria informada pertence a esta org
    let categoryName: string | null = null
    if (categoryId) {
      const [owned] = await db
        .select({ nome: orgProductCategories.nome })
        .from(orgProductCategories)
        .where(and(eq(orgProductCategories.id, categoryId), eq(orgProductCategories.organizationId, user.organizationId)))
        .limit(1)
      if (!owned) return NextResponse.json({ error: 'Categoria não encontrada' }, { status: 400 })
      categoryName = owned.nome
    }

    const [updated] = await db
      .update(orgProducts)
      .set({
        nome,
        descricao: descricao ?? null,
        categoryId: categoryId || null,
        unidade: unidade ?? 'un',
        quantidadeMinima: quantidadeMinima != null ? String(quantidadeMinima) : '0',
        precoCusto: precoCusto != null ? String(precoCusto) : null,
        codigoBarras: codigoBarras ?? null,
        isEmbalagem: !!isEmbalagem,
        ativo: ativo !== false,
        updatedAt: new Date(),
      })
      .where(and(eq(orgProducts.id, id), eq(orgProducts.organizationId, user.organizationId)))
      .returning()

    return NextResponse.json({
      id:               updated.id,
      organization_id:  updated.organizationId,
      nome:             updated.nome,
      descricao:        updated.descricao,
      categoria:        categoryName,
      category_id:      updated.categoryId,
      unidade:          updated.unidade,
      quantidade_atual: Number(updated.quantidadeAtual ?? 0),
      quantidade_minima: Number(updated.quantidadeMinima ?? 0),
      preco_custo:      updated.precoCusto != null ? Number(updated.precoCusto) : null,
      codigo_barras:    updated.codigoBarras,
      is_embalagem:     updated.isEmbalagem,
      ativo:            updated.ativo,
      created_at:       updated.createdAt,
      updated_at:       updated.updatedAt,
    })
  } catch (error) {
    const msg = (error as Error).message
    if (msg === 'UNAUTHORIZED') return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    if (msg === 'FORBIDDEN') return NextResponse.json({ error: 'Acesso negado' }, { status: 403 })
    if (msg === 'NOT_FOUND') return NextResponse.json({ error: 'Não encontrado' }, { status: 404 })
    logServerError('[PUT /api/inventory/products/[id]]', error, undefined, organizationId); console.error('[PUT /api/inventory/products/[id]]', error)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}

export async function DELETE(_: Request, { params }: { params: Promise<{ id: string }> }) {
  let organizationId: string | undefined
  try {
    const user = await requireAuth()
    assertPermission(user, 'estoque')
    organizationId = user.organizationId
    const { id } = await params
    await checkPlanAndProduct(user.organizationId, id)

    await db
      .update(orgProducts)
      .set({ ativo: false, updatedAt: new Date() })
      .where(and(eq(orgProducts.id, id), eq(orgProducts.organizationId, user.organizationId)))

    return NextResponse.json({ success: true })
  } catch (error) {
    const msg = (error as Error).message
    if (msg === 'UNAUTHORIZED') return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    if (msg === 'FORBIDDEN') return NextResponse.json({ error: 'Acesso negado' }, { status: 403 })
    if (msg === 'NOT_FOUND') return NextResponse.json({ error: 'Não encontrado' }, { status: 404 })
    logServerError('[DELETE /api/inventory/products/[id]]', error, undefined, organizationId); console.error('[DELETE /api/inventory/products/[id]]', error)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}
