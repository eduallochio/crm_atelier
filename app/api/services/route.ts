import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { orgServices, organizations } from '@/lib/db/schema'
import { eq, and, count } from 'drizzle-orm'
import { requireAuth, assertPermission } from '@/lib/auth/session'
import { getPlanLimits, hasLifetimeLicense, limitExceededResponse } from '@/lib/plan-limits'
import { logServerError } from '@/lib/log-error'

type OrgService = typeof orgServices.$inferSelect

/** NaN/Infinity nunca devem virar string de coluna numeric — vira texto inválido no banco */
function sanitizeHorasTrabalho(value: unknown): string | null {
  const n = Number(value)
  return value != null && Number.isFinite(n) ? String(n) : null
}

function mapService(s: OrgService) {
  return {
    id:                   s.id,
    organization_id:      s.organizationId,
    nome:                 s.nome,
    descricao:            s.descricao,
    preco:                Number(s.preco ?? 0),
    categoria:            s.categoria,
    tempo_estimado:       s.tempoEstimado,
    horas_trabalho:       s.horasTrabalho != null ? Number(s.horasTrabalho) : null,
    tempo_minimo:         s.tempoMinimo,
    tempo_maximo:         s.tempoMaximo,
    observacoes_tecnicas: s.observacoesTecnicas,
    nivel_dificuldade:    s.nivelDificuldade,
    custo_materiais:      Number(s.custoMateriais ?? 0),
    ativo:                s.ativo,
    created_at:           s.createdAt,
    materiais_produtos:   s.materiaisJson
      ? (Array.isArray(s.materiaisJson) ? s.materiaisJson : [])
      : (s.materiais ? JSON.parse(s.materiais as string) : []),
  }
}

export async function GET() {
  let organizationId: string | undefined
  try {
    const user = await requireAuth()
    assertPermission(user, 'servicos')
    organizationId = user.organizationId

    const services = await db
      .select()
      .from(orgServices)
      .where(eq(orgServices.organizationId, user.organizationId))
      .orderBy(orgServices.createdAt)

    const mapped = services.map(s => ({
      id:                   s.id,
      organization_id:      s.organizationId,
      nome:                 s.nome,
      descricao:            s.descricao,
      preco:                Number(s.preco ?? 0),
      categoria:            s.categoria,
      tempo_estimado:       s.tempoEstimado,
      horas_trabalho:       s.horasTrabalho != null ? Number(s.horasTrabalho) : null,
      tempo_minimo:         s.tempoMinimo,
      tempo_maximo:         s.tempoMaximo,
      observacoes_tecnicas: s.observacoesTecnicas,
      nivel_dificuldade:    s.nivelDificuldade,
      custo_materiais:      Number(s.custoMateriais ?? 0),
      ativo:                s.ativo,
      created_at:           s.createdAt,
      materiais_produtos:   s.materiaisJson
        ? (Array.isArray(s.materiaisJson) ? s.materiaisJson : [])
        : (s.materiais ? JSON.parse(s.materiais) : []),
    }))

    return NextResponse.json(mapped)
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    }
    if ((error as Error).message === 'SUSPENDED') {
      return NextResponse.json({ error: 'Conta suspensa' }, { status: 403 })
    }
    if ((error as Error).message === 'FORBIDDEN')
      return NextResponse.json({ error: 'Acesso negado' }, { status: 403 })
    logServerError('[GET /api/services]', error, undefined, organizationId); console.error('[GET /api/services]', error)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  let organizationId: string | undefined
  try {
    const user = await requireAuth()
    assertPermission(user, 'servicos')
    organizationId = user.organizationId
    const body = await request.json()

    // Verificar limite do plano
    const [orgRow, servicesCountRow, limits, lifetime] = await Promise.all([
      db
        .select({ plan: organizations.plan, cnpj: organizations.cnpj })
        .from(organizations)
        .where(eq(organizations.id, user.organizationId))
        .then(r => r[0]),
      db
        .select({ count: count() })
        .from(orgServices)
        .where(eq(orgServices.organizationId, user.organizationId))
        .then(r => r[0]),
      getPlanLimits(),
      hasLifetimeLicense(user.organizationId),
    ])

    if (!lifetime && orgRow?.plan === 'free' && (servicesCountRow?.count ?? 0) >= limits.max_services_free) {
      return NextResponse.json(
        limitExceededResponse('serviços', limits.max_services_free),
        { status: 403 }
      )
    }

    const preco = parseFloat(String(body.preco).replace(/[^\d,]/g, '').replace(',', '.')) || 0

    const materiais_produtos: Array<{ preco_custo?: number; quantidade: number }> = body.materiais_produtos ?? []
    const custoMateriais = materiais_produtos.length > 0
      ? String(materiais_produtos.reduce((acc, m) => acc + (m.preco_custo ?? 0) * m.quantidade, 0))
      : null
    const materiaisJson = materiais_produtos.length > 0
      ? JSON.stringify(materiais_produtos)
      : null

    const [inserted] = await db
      .insert(orgServices)
      .values({
        organizationId:      user.organizationId,
        nome:                body.nome,
        descricao:           body.descricao || null,
        preco:               String(preco),
        categoria:           body.categoria || null,
        tempoEstimado:       body.tempo_estimado || null,
        horasTrabalho:       sanitizeHorasTrabalho(body.horas_trabalho),
        custoMateriais:      custoMateriais,
        materiais:           materiaisJson,
        materiaisJson:       materiais_produtos.length > 0 ? materiais_produtos : null,
        observacoesTecnicas: body.observacoes_tecnicas || null,
        nivelDificuldade:    body.nivel_dificuldade || null,
        tempoMinimo:         body.tempo_minimo || null,
        tempoMaximo:         body.tempo_maximo || null,
        ativo:               body.ativo !== false,
      })
      .returning()

    return NextResponse.json(mapService(inserted), { status: 201 })
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    }
    if ((error as Error).message === 'SUSPENDED') {
      return NextResponse.json({ error: 'Conta suspensa' }, { status: 403 })
    }
    if ((error as Error).message === 'FORBIDDEN')
      return NextResponse.json({ error: 'Acesso negado' }, { status: 403 })
    logServerError('[POST /api/services]', error, undefined, organizationId); console.error('[POST /api/services]', error)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}
