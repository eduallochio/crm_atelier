/**
 * Reset de dados da organização, por módulo — usado em
 * app/api/organizations/reset/route.ts.
 *
 * Cada módulo mapeia pra um grupo de tabelas. Alguns módulos têm FK
 * 'no action' apontando para outro módulo (ex: org_receivables.client_id
 * bloqueia a exclusão do cliente) — expandDependencies() garante que o
 * módulo dependente é sempre incluído junto, para a transação nunca
 * quebrar no meio por violação de FK.
 */

import { eq, inArray } from 'drizzle-orm'
import type { db as dbClient } from '@/lib/db'
import { expandDependencies, type ResetModule } from '@/lib/data-reset-shared'
import {
  orgClients,
  orgServices,
  orgServiceOrders,
  orgServiceOrderItems,
  orgServiceOrderEmbalagens,
  orgServiceOrderHistory,
  orgServiceOrderNotes,
  orgReceivables,
  orgPayables,
  orgRecurringExpenses,
  orgTransactions,
  orgCashiers,
  orgCashierSessions,
  orgCashierMovements,
  orgCashierReconciliations,
  orgMonthlyGoals,
  orgProducts,
  orgProductCategories,
  orgStockEntries,
  orgStockEntryItems,
  orgStockExits,
  orgStockExitItems,
  orgSuppliers,
  orgOrderSequences,
  usageMetrics,
  orgDeletionLog,
} from '@/lib/db/schema'

export type { ResetModule } from '@/lib/data-reset-shared'
export { MODULE_LABELS, expandDependencies } from '@/lib/data-reset-shared'

type Tx = Parameters<Parameters<typeof dbClient.transaction>[0]>[0]

async function deleteOrders(tx: Tx, organizationId: string) {
  const orders = await tx
    .select({ id: orgServiceOrders.id })
    .from(orgServiceOrders)
    .where(eq(orgServiceOrders.organizationId, organizationId))
  const orderIds = orders.map((o) => o.id)
  if (orderIds.length > 0) {
    await tx.delete(orgServiceOrderNotes).where(inArray(orgServiceOrderNotes.orderId, orderIds))
    await tx.delete(orgServiceOrderHistory).where(inArray(orgServiceOrderHistory.orderId, orderIds))
    await tx.delete(orgServiceOrderEmbalagens).where(inArray(orgServiceOrderEmbalagens.orderId, orderIds))
    await tx.delete(orgServiceOrderItems).where(inArray(orgServiceOrderItems.orderId, orderIds))
  }
  await tx.delete(orgServiceOrders).where(eq(orgServiceOrders.organizationId, organizationId))
  await tx
    .update(orgOrderSequences)
    .set({ lastNumero: 0, updatedAt: new Date() })
    .where(eq(orgOrderSequences.organizationId, organizationId))
  await tx
    .update(usageMetrics)
    .set({ ordersCount: 0, updatedAt: new Date() })
    .where(eq(usageMetrics.organizationId, organizationId))
}

async function deleteClients(tx: Tx, organizationId: string) {
  await tx.delete(orgClients).where(eq(orgClients.organizationId, organizationId))
  await tx
    .update(usageMetrics)
    .set({ clientsCount: 0, updatedAt: new Date() })
    .where(eq(usageMetrics.organizationId, organizationId))
}

async function deleteServices(tx: Tx, organizationId: string) {
  await tx.delete(orgServices).where(eq(orgServices.organizationId, organizationId))
}

async function deleteFinancial(tx: Tx, organizationId: string) {
  const sessions = await tx
    .select({ id: orgCashierSessions.id })
    .from(orgCashierSessions)
    .where(eq(orgCashierSessions.organizationId, organizationId))
  const sessionIds = sessions.map((s) => s.id)
  if (sessionIds.length > 0) {
    await tx.delete(orgCashierReconciliations).where(inArray(orgCashierReconciliations.sessaoId, sessionIds))
    await tx.delete(orgCashierMovements).where(inArray(orgCashierMovements.sessaoId, sessionIds))
  }
  await tx.delete(orgCashierSessions).where(eq(orgCashierSessions.organizationId, organizationId))
  await tx.delete(orgCashiers).where(eq(orgCashiers.organizationId, organizationId))
  await tx.delete(orgTransactions).where(eq(orgTransactions.organizationId, organizationId))
  await tx.delete(orgReceivables).where(eq(orgReceivables.organizationId, organizationId))
  await tx.delete(orgPayables).where(eq(orgPayables.organizationId, organizationId))
  await tx.delete(orgRecurringExpenses).where(eq(orgRecurringExpenses.organizationId, organizationId))
  await tx.delete(orgMonthlyGoals).where(eq(orgMonthlyGoals.organizationId, organizationId))
}

async function deleteInventory(tx: Tx, organizationId: string) {
  const entries = await tx
    .select({ id: orgStockEntries.id })
    .from(orgStockEntries)
    .where(eq(orgStockEntries.organizationId, organizationId))
  const entryIds = entries.map((e) => e.id)
  if (entryIds.length > 0) {
    await tx.delete(orgStockEntryItems).where(inArray(orgStockEntryItems.entryId, entryIds))
  }
  await tx.delete(orgStockEntries).where(eq(orgStockEntries.organizationId, organizationId))

  const exits = await tx
    .select({ id: orgStockExits.id })
    .from(orgStockExits)
    .where(eq(orgStockExits.organizationId, organizationId))
  const exitIds = exits.map((e) => e.id)
  if (exitIds.length > 0) {
    // handle_stock_exit_item() soma a quantidade de volta ao produto no
    // DELETE — efeito colateral irrelevante aqui porque o produto inteiro
    // é apagado logo abaixo, então o valor intermediário nunca é lido.
    await tx.delete(orgStockExitItems).where(inArray(orgStockExitItems.exitId, exitIds))
  }
  await tx.delete(orgStockExits).where(eq(orgStockExits.organizationId, organizationId))

  await tx.delete(orgProducts).where(eq(orgProducts.organizationId, organizationId))
  await tx.delete(orgProductCategories).where(eq(orgProductCategories.organizationId, organizationId))
}

async function deleteSuppliers(tx: Tx, organizationId: string) {
  await tx.delete(orgSuppliers).where(eq(orgSuppliers.organizationId, organizationId))
}

const DELETERS: Record<ResetModule, (tx: Tx, organizationId: string) => Promise<void>> = {
  orders: deleteOrders,
  clients: deleteClients,
  services: deleteServices,
  financial: deleteFinancial,
  inventory: deleteInventory,
  suppliers: deleteSuppliers,
}

export async function resetModules(
  tx: Tx,
  organizationId: string,
  modules: ResetModule[],
  actor: { userId: string; userEmail: string }
): Promise<void> {
  const ordered = expandDependencies(modules)
  // Uma única linha resumindo o reset inteiro — snapshot por módulo
  // repetiria o mesmo requestedModules/expandedModules em cada linha,
  // sem informação adicional.
  await tx.insert(orgDeletionLog).values({
    organizationId,
    userId: actor.userId,
    userEmail: actor.userEmail,
    resourceType: 'bulk_reset',
    resourceId: organizationId,
    snapshot: { requestedModules: modules, expandedModules: ordered },
  })
  for (const mod of ordered) {
    await DELETERS[mod](tx, organizationId)
  }
}
