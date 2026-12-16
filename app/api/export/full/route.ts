import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import {
  orgClients, orgServices, orgServiceOrders, orgServiceOrderItems,
  orgTransactions, orgReceivables, orgPayables, orgSuppliers,
  orgProducts, orgStockEntries, orgStockEntryItems, orgStockExits, orgStockExitItems,
  orgCashierSessions, orgCashierMovements,
} from '@/lib/db/schema'
import { eq } from 'drizzle-orm'
import { requireAuth } from '@/lib/auth/session'
import { logServerError } from '@/lib/log-error'

export async function GET() {
  let organizationId: string | undefined
  try {
    const user = await requireAuth()
    organizationId = user.organizationId

    if (!user.isOwner) {
      return NextResponse.json({ error: 'Apenas o proprietário pode baixar o backup completo' }, { status: 403 })
    }

    const [
      clients, services, serviceOrders, serviceOrderItems,
      transactions, receivables, payables, suppliers,
      products, stockEntries, stockEntryItems, stockExits, stockExitItems,
      cashierSessions, cashierMovements,
    ] = await Promise.all([
      db.select().from(orgClients).where(eq(orgClients.organizationId, organizationId)),
      db.select().from(orgServices).where(eq(orgServices.organizationId, organizationId)),
      db.select().from(orgServiceOrders).where(eq(orgServiceOrders.organizationId, organizationId)),
      db.select({
        id: orgServiceOrderItems.id,
        orderId: orgServiceOrderItems.orderId,
        serviceId: orgServiceOrderItems.serviceId,
        serviceNome: orgServiceOrderItems.serviceNome,
        quantidade: orgServiceOrderItems.quantidade,
        valorUnitario: orgServiceOrderItems.valorUnitario,
        valorTotal: orgServiceOrderItems.valorTotal,
        observacoes: orgServiceOrderItems.observacoes,
        createdAt: orgServiceOrderItems.createdAt,
      }).from(orgServiceOrderItems)
        .innerJoin(orgServiceOrders, eq(orgServiceOrders.id, orgServiceOrderItems.orderId))
        .where(eq(orgServiceOrders.organizationId, organizationId)),
      db.select().from(orgTransactions).where(eq(orgTransactions.organizationId, organizationId)),
      db.select().from(orgReceivables).where(eq(orgReceivables.organizationId, organizationId)),
      db.select().from(orgPayables).where(eq(orgPayables.organizationId, organizationId)),
      db.select().from(orgSuppliers).where(eq(orgSuppliers.organizationId, organizationId)),
      db.select().from(orgProducts).where(eq(orgProducts.organizationId, organizationId)),
      db.select().from(orgStockEntries).where(eq(orgStockEntries.organizationId, organizationId)),
      db.select({
        id: orgStockEntryItems.id,
        entryId: orgStockEntryItems.entryId,
        productId: orgStockEntryItems.productId,
        produtoNome: orgStockEntryItems.produtoNome,
        quantidade: orgStockEntryItems.quantidade,
        unidade: orgStockEntryItems.unidade,
        precoUnitario: orgStockEntryItems.precoUnitario,
        precoTotal: orgStockEntryItems.precoTotal,
      }).from(orgStockEntryItems)
        .innerJoin(orgStockEntries, eq(orgStockEntries.id, orgStockEntryItems.entryId))
        .where(eq(orgStockEntries.organizationId, organizationId)),
      db.select().from(orgStockExits).where(eq(orgStockExits.organizationId, organizationId)),
      db.select({
        id: orgStockExitItems.id,
        exitId: orgStockExitItems.exitId,
        productId: orgStockExitItems.productId,
        produtoNome: orgStockExitItems.produtoNome,
        quantidade: orgStockExitItems.quantidade,
        unidade: orgStockExitItems.unidade,
      }).from(orgStockExitItems)
        .innerJoin(orgStockExits, eq(orgStockExits.id, orgStockExitItems.exitId))
        .where(eq(orgStockExits.organizationId, organizationId)),
      db.select().from(orgCashierSessions).where(eq(orgCashierSessions.organizationId, organizationId)),
      db.select().from(orgCashierMovements).where(eq(orgCashierMovements.organizationId, organizationId)),
    ])

    return NextResponse.json({
      clients, services, serviceOrders, serviceOrderItems,
      transactions, receivables, payables, suppliers,
      products, stockEntries, stockEntryItems, stockExits, stockExitItems,
      cashierSessions, cashierMovements,
    })
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED')
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    if ((error as Error).message === 'SUSPENDED')
      return NextResponse.json({ error: 'Conta suspensa' }, { status: 403 })
    logServerError('[GET /api/export/full]', error, undefined, organizationId)
    console.error('[GET /api/export/full]', error)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}
