/**
 * Tipos e grafo de dependências do reset de dados — sem nenhum import de
 * Drizzle/banco, para poder ser usado também no client (dialog de
 * confirmação) sem puxar o schema do banco pro bundle do browser.
 *
 * A lógica de exclusão em si (server-only) fica em lib/data-reset.ts.
 */

export type ResetModule =
  | 'orders'
  | 'clients'
  | 'services'
  | 'financial'
  | 'inventory'
  | 'suppliers'

export const MODULE_LABELS: Record<ResetModule, string> = {
  orders: 'Ordens de Serviço',
  clients: 'Clientes',
  services: 'Serviços',
  financial: 'Financeiro (contas, transações, caixa, metas)',
  inventory: 'Estoque (produtos, entradas, saídas)',
  suppliers: 'Fornecedores',
}

// Se a chave for marcada, os módulos no array também precisam ser
// apagados junto — sempre (inclui dependências "fracas", que não
// quebrariam a transação mas deixariam dado órfão em sentido de
// negócio, ex: OS "paga" sem nenhuma transação vinculada).
const MODULE_DEPENDENCIES: Record<ResetModule, ResetModule[]> = {
  orders: [],
  clients: ['orders', 'financial'],
  services: [],
  financial: ['orders'],
  inventory: ['orders'],
  suppliers: ['inventory', 'financial', 'orders'],
}

export function expandDependencies(selected: ResetModule[]): ResetModule[] {
  const result = new Set<ResetModule>()
  const queue = [...selected]
  while (queue.length > 0) {
    const mod = queue.pop()!
    if (result.has(mod)) continue
    result.add(mod)
    queue.push(...MODULE_DEPENDENCIES[mod])
  }
  // Ordem de exclusão fixa (filho → pai entre módulos), independente da
  // ordem em que o usuário marcou os checkboxes.
  const DELETION_ORDER: ResetModule[] = ['financial', 'inventory', 'orders', 'clients', 'suppliers', 'services']
  return DELETION_ORDER.filter((m) => result.has(m))
}
