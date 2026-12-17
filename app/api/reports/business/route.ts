import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { orgServices, orgServiceOrderItems, orgServiceOrders, orgClients, orgTransactions } from '@/lib/db/schema'
import { eq, and, sql as drizzleSql } from 'drizzle-orm'
import { requireAuth, assertPermission } from '@/lib/auth/session'
import { logServerError } from '@/lib/log-error'
import {
  calcularLucroPorServico,
  calcularRankingClientes,
  calcularFaturamentoPorPeriodo,
  calcularReceitaPorCategoria,
} from '@/lib/reports'

type ReportType = 'lucro-servico' | 'ranking-clientes' | 'faturamento-periodo' | 'receita-categoria'

export async function GET(req: Request) {
  let organizationId: string | undefined
  try {
    const user = await requireAuth()
    assertPermission(user, 'relatorios')
    organizationId = user.organizationId

    const type = new URL(req.url).searchParams.get('type') as ReportType | null

    if (type === 'lucro-servico') {
      const rows = await db
        .select({
          serviceId:      orgServices.id,
          nome:           orgServices.nome,
          custoMateriais: orgServices.custoMateriais,
          quantidade:     drizzleSql<number>`coalesce(sum(${orgServiceOrderItems.quantidade}), 0)`,
          receitaTotal:   drizzleSql<number>`coalesce(sum(${orgServiceOrderItems.valorTotal}), 0)`,
        })
        .from(orgServices)
        .leftJoin(orgServiceOrderItems, eq(orgServiceOrderItems.serviceId, orgServices.id))
        .where(eq(orgServices.organizationId, organizationId))
        .groupBy(orgServices.id, orgServices.nome, orgServices.custoMateriais)

      const data = calcularLucroPorServico(
        rows.map((r) => ({
          serviceId: r.serviceId,
          nome: r.nome,
          custoMateriais: r.custoMateriais != null ? Number(r.custoMateriais) : null,
          quantidadeVendida: Number(r.quantidade) || 0,
          receitaTotal: Number(r.receitaTotal) || 0,
        })),
      )
      return NextResponse.json({ type, data })
    }

    if (type === 'ranking-clientes') {
      const rows = await db
        .select({
          clientId:     orgClients.id,
          nome:         orgClients.nome,
          valorTotal:   orgServiceOrders.valorTotal,
          dataAbertura: orgServiceOrders.dataAbertura,
        })
        .from(orgServiceOrders)
        .innerJoin(orgClients, eq(orgClients.id, orgServiceOrders.clientId))
        .where(eq(orgServiceOrders.organizationId, organizationId))

      const data = calcularRankingClientes(
        rows.map((r) => ({
          clientId: r.clientId,
          nome: r.nome,
          valorTotal: Number(r.valorTotal) || 0,
          dataAbertura: r.dataAbertura ?? new Date().toISOString(),
        })),
      )
      return NextResponse.json({ type, data })
    }

    if (type === 'faturamento-periodo') {
      const rows = await db
        .select({
          tipo:          orgTransactions.tipo,
          valor:         orgTransactions.valor,
          dataTransacao: orgTransactions.dataTransacao,
        })
        .from(orgTransactions)
        .where(eq(orgTransactions.organizationId, organizationId))

      const data = calcularFaturamentoPorPeriodo(
        rows.map((r) => ({ tipo: r.tipo, valor: Number(r.valor) || 0, dataTransacao: r.dataTransacao })),
        12,
      )
      return NextResponse.json({ type, data })
    }

    if (type === 'receita-categoria') {
      const rows = await db
        .select({
          categoria:    orgServices.categoria,
          quantidade:   drizzleSql<number>`coalesce(sum(${orgServiceOrderItems.quantidade}), 0)`,
          receitaTotal: drizzleSql<number>`coalesce(sum(${orgServiceOrderItems.valorTotal}), 0)`,
        })
        .from(orgServiceOrderItems)
        .innerJoin(orgServices, eq(orgServices.id, orgServiceOrderItems.serviceId))
        .where(eq(orgServices.organizationId, organizationId))
        .groupBy(orgServices.categoria)

      const data = calcularReceitaPorCategoria(
        rows.map((r) => ({
          categoria: r.categoria,
          quantidade: Number(r.quantidade) || 0,
          receitaTotal: Number(r.receitaTotal) || 0,
        })),
      )
      return NextResponse.json({ type, data })
    }

    return NextResponse.json({ error: 'Tipo de relatório inválido' }, { status: 400 })
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED')
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    if ((error as Error).message === 'SUSPENDED')
      return NextResponse.json({ error: 'Conta suspensa' }, { status: 403 })
    if ((error as Error).message === 'FORBIDDEN')
      return NextResponse.json({ error: 'Acesso negado' }, { status: 403 })
    logServerError('[GET /api/reports/business]', error, undefined, organizationId)
    console.error('[GET /api/reports/business]', error)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}
