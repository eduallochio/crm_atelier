'use client'

import { useState } from 'react'
import { format } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { MoreHorizontal, Eye, Edit, ChevronDown, ChevronUp } from 'lucide-react'
import Link from 'next/link'
import { PlanBadge, StateBadge, UsageBadge } from './subscription-badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'

interface Organization {
  id: string
  name: string
  plan: string
  state: 'active' | 'trial' | 'cancelled' | 'suspended'
  created_at: string
  users_count: number
  clients_count: number
  orders_count: number
  usage_level: 'active' | 'setup_only' | 'no_activity'
  last_seen_at: string | null
  days_since_last_activity: number | null
  completion_rate: number | null
  avg_order_value: number | null
  products_count: number
  stock_entries_count: number
  time_to_activation_days: number | null
  mrr: number
}

interface OrganizationTableProps {
  organizations: Organization[]
  loading: boolean
  selectedOrgs: string[]
  onSelectOrgs: (ids: string[]) => void
  onRefresh: () => void
}

export function OrganizationTable({
  organizations,
  loading,
  selectedOrgs,
  onSelectOrgs,
}: OrganizationTableProps) {
  // Desktop: Ticket Médio/Estoque/Ativação são úteis mas secundárias —
  // ficam escondidas por padrão pra não empurrar "Ações" pra fora da vista
  // inicial. Mobile já prioriza por padrão no card (ver expandedMobileCards
  // abaixo); esse toggle é só da tabela.
  const [showExtraColumns, setShowExtraColumns] = useState(false)
  const [expandedMobileCards, setExpandedMobileCards] = useState<Set<string>>(new Set())

  const toggleMobileCard = (id: string) => {
    setExpandedMobileCards((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const toggleSelectAll = () => {
    if (selectedOrgs.length === organizations.length) {
      onSelectOrgs([])
    } else {
      onSelectOrgs(organizations.map((o) => o.id))
    }
  }

  const toggleSelectOrg = (id: string) => {
    if (selectedOrgs.includes(id)) {
      onSelectOrgs(selectedOrgs.filter((i) => i !== id))
    } else {
      onSelectOrgs([...selectedOrgs, id])
    }
  }

  const orgIdShort = (id: string) => `${id.slice(0, 8)}...`
  const orgMrr = (mrr: number) => (mrr > 0 ? `R$ ${mrr.toFixed(2)}` : '-')
  const orgAvgOrderValue = (value: number | null) => (value !== null ? `R$ ${value.toFixed(2)}` : '—')

  // Estoque é Pro+ — Free mostra "—" (indisponível), não "0" (que pareceria
  // "tem o recurso e não usa"), já que o recurso nem está liberado.
  const orgStockUsage = (plan: string, productsCount: number, stockEntriesCount: number) => {
    if (plan === 'free') return '—'
    return `${productsCount} produto${productsCount === 1 ? '' : 's'} / ${stockEntriesCount} entrada${stockEntriesCount === 1 ? '' : 's'}`
  }
  const orgCreatedAt = (createdAt: string) => (createdAt ? format(new Date(createdAt), 'dd/MM/yyyy', { locale: ptBR }) : '—')

  // Cor de alerta progressiva: mais tempo sem atividade = mais vermelho.
  // Nunca ativou (days === null) é um problema diferente, já coberto pelo
  // badge "Sem atividade"/"Só cadastro" — aqui mostramos neutro.
  const lastActivityLabel = (days: number | null) => {
    if (days === null) return { text: '—', className: 'text-gray-400 dark:text-gray-500' }
    if (days === 0) return { text: 'Hoje', className: 'text-green-600 dark:text-green-400' }
    if (days <= 7) return { text: `${days}d atrás`, className: 'text-green-600 dark:text-green-400' }
    if (days <= 30) return { text: `${days}d atrás`, className: 'text-yellow-600 dark:text-yellow-400' }
    return { text: `${days}d atrás`, className: 'text-red-600 dark:text-red-400 font-medium' }
  }

  // Último acesso real à plataforma (profiles.last_seen_at, gravado por
  // requireAuth() no máximo 1x/dia) — distinto de "última atividade", que
  // só conta OS/pagamento/caixa. Mesma escala de cor por recência.
  const lastSeenLabel = (lastSeenAt: string | null) => {
    if (!lastSeenAt) return { text: '—', className: 'text-gray-400 dark:text-gray-500' }
    const days = Math.max(0, Math.floor((Date.now() - new Date(lastSeenAt).getTime()) / (1000 * 60 * 60 * 24)))
    if (days === 0) return { text: 'Hoje', className: 'text-green-600 dark:text-green-400' }
    if (days <= 7) return { text: `${days}d atrás`, className: 'text-green-600 dark:text-green-400' }
    if (days <= 30) return { text: `${days}d atrás`, className: 'text-yellow-600 dark:text-yellow-400' }
    return { text: `${days}d atrás`, className: 'text-red-600 dark:text-red-400 font-medium' }
  }

  // Tempo até a primeira ativação — ao contrário de "última atividade",
  // aqui MENOS dias é melhor (ativou rápido), então a cor inverte: verde
  // pra rápido, vermelho pra demorado. null = nunca ativou (usage_level
  // já mostra isso) — "—" neutro, não um falso "0 dias".
  const timeToActivationLabel = (days: number | null) => {
    if (days === null) return { text: '—', className: 'text-gray-400 dark:text-gray-500' }
    if (days === 0) return { text: 'No mesmo dia', className: 'text-green-600 dark:text-green-400' }
    if (days <= 3) return { text: `${days}d`, className: 'text-green-600 dark:text-green-400' }
    if (days <= 14) return { text: `${days}d`, className: 'text-yellow-600 dark:text-yellow-400' }
    return { text: `${days}d`, className: 'text-red-600 dark:text-red-400 font-medium' }
  }

  // null = nenhuma OS elegível (sem OS, ou só canceladas) — mostrar neutro
  // em vez de "0%", que pareceria desempenho ruim em vez de "sem dados".
  const completionRateLabel = (rate: number | null) => {
    if (rate === null) return { text: '—', className: 'text-gray-400 dark:text-gray-500' }
    const pct = `${Math.round(rate * 100)}%`
    if (rate >= 0.7) return { text: pct, className: 'text-green-600 dark:text-green-400' }
    if (rate >= 0.4) return { text: pct, className: 'text-yellow-600 dark:text-yellow-400' }
    return { text: pct, className: 'text-red-600 dark:text-red-400 font-medium' }
  }

  if (loading) {
    return (
      <div className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-800 overflow-hidden">
        <div className="border-b border-gray-200 dark:border-gray-800 px-6 py-3 bg-gray-50 dark:bg-gray-800 flex gap-6">
          {[32, 20, 16, 16, 12, 14, 14, 14, 14, 20].map((w, i) => (
            <Skeleton key={i} className={`h-3 w-${w}`} />
          ))}
        </div>
        {[1, 2, 3, 4, 5, 6].map((i) => (
          <div key={i} className="flex items-center gap-6 px-6 py-4 border-b border-gray-100 dark:border-gray-800 last:border-0">
            <Skeleton className="h-4 w-4 rounded" />
            <Skeleton className="h-4 w-36" />
            <Skeleton className="h-5 w-14 rounded-full" />
            <Skeleton className="h-5 w-16 rounded-full" />
            <Skeleton className="h-5 w-20 rounded-full" />
            <Skeleton className="h-4 w-10" />
            <Skeleton className="h-4 w-10" />
            <Skeleton className="h-4 w-10" />
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-8 w-8 rounded-md ml-auto" />
          </div>
        ))}
      </div>
    )
  }

  if (organizations.length === 0) {
    return (
      <div className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-800 p-12">
        <p className="text-center text-gray-600 dark:text-gray-400">
          Nenhuma organização encontrada
        </p>
      </div>
    )
  }

  return (
    <div className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-800 overflow-hidden">
      {/* Mobile: cards empilhados — a tabela abaixo (md:block) é densa
          demais pra telas pequenas, mesmo com scroll horizontal */}
      <div className="md:hidden">
        <div className="flex items-center gap-2 border-b border-gray-200 px-4 py-3 dark:border-gray-800">
          <input
            id="org-select-all-mobile"
            type="checkbox"
            checked={selectedOrgs.length === organizations.length}
            onChange={toggleSelectAll}
            className="rounded border-gray-300 dark:border-gray-700"
          />
          <label htmlFor="org-select-all-mobile" className="text-sm text-gray-600 dark:text-gray-400">
            Selecionar todos
          </label>
        </div>
        <div className="divide-y divide-gray-100 dark:divide-gray-800">
          {organizations.map((org) => {
            const checkboxId = `org-select-${org.id}`
            return (
              <div key={org.id} className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <label htmlFor={checkboxId} className="flex min-w-0 items-start gap-3">
                    <input
                      id={checkboxId}
                      type="checkbox"
                      checked={selectedOrgs.includes(org.id)}
                      onChange={() => toggleSelectOrg(org.id)}
                      className="mt-1 shrink-0 rounded border-gray-300 dark:border-gray-700"
                    />
                    <span className="min-w-0">
                      <p className="font-medium text-gray-900 dark:text-white truncate">{org.name}</p>
                      <p className="text-sm text-gray-500 dark:text-gray-400">{orgIdShort(org.id)}</p>
                    </span>
                  </label>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button variant="ghost" size="sm" asChild>
                      <Link href={`/admin/organizations/${org.id}`}>
                        <Eye className="w-4 h-4" />
                      </Link>
                    </Button>
                    <Button variant="ghost" size="sm">
                      <Edit className="w-4 h-4" />
                    </Button>
                    <Button variant="ghost" size="sm">
                      <MoreHorizontal className="w-4 h-4" />
                    </Button>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <PlanBadge plan={org.plan} />
                  <StateBadge state={org.state} />
                  <UsageBadge usage={org.usage_level} />
                </div>

                {/* 4 sinais mais diretos de risco de abandono, sempre visíveis
                    sem precisar expandir — o resto é contexto complementar */}
                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                  <div className="flex justify-between">
                    <dt className="text-gray-500 dark:text-gray-400">Últ. atividade</dt>
                    <dd className={lastActivityLabel(org.days_since_last_activity).className}>
                      {lastActivityLabel(org.days_since_last_activity).text}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-gray-500 dark:text-gray-400">Clientes</dt>
                    <dd className="font-medium text-gray-900 dark:text-white">{org.clients_count}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-gray-500 dark:text-gray-400">MRR</dt>
                    <dd className="font-medium text-gray-900 dark:text-white">{orgMrr(org.mrr)}</dd>
                  </div>
                </dl>

                {expandedMobileCards.has(org.id) && (
                  <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                    <div className="flex justify-between">
                      <dt className="text-gray-500 dark:text-gray-400">Usuários</dt>
                      <dd className="font-medium text-gray-900 dark:text-white">{org.users_count}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-gray-500 dark:text-gray-400">OS</dt>
                      <dd className="font-medium text-gray-900 dark:text-white">{org.orders_count}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-gray-500 dark:text-gray-400">Conclusão de OS</dt>
                      <dd className={completionRateLabel(org.completion_rate).className}>
                        {completionRateLabel(org.completion_rate).text}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-gray-500 dark:text-gray-400">Ticket médio</dt>
                      <dd className="font-medium text-gray-900 dark:text-white">{orgAvgOrderValue(org.avg_order_value)}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-gray-500 dark:text-gray-400">Estoque</dt>
                      <dd className="font-medium text-gray-900 dark:text-white">
                        {orgStockUsage(org.plan, org.products_count, org.stock_entries_count)}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-gray-500 dark:text-gray-400">Ativação</dt>
                      <dd className={timeToActivationLabel(org.time_to_activation_days).className}>
                        {timeToActivationLabel(org.time_to_activation_days).text}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-gray-500 dark:text-gray-400">Último acesso</dt>
                      <dd className={lastSeenLabel(org.last_seen_at).className}>
                        {lastSeenLabel(org.last_seen_at).text}
                      </dd>
                    </div>
                  </dl>
                )}

                <button
                  type="button"
                  onClick={() => toggleMobileCard(org.id)}
                  className="mt-2 flex items-center gap-1 text-xs font-medium text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
                >
                  {expandedMobileCards.has(org.id) ? (
                    <>Ver menos <ChevronUp className="h-3.5 w-3.5" /></>
                  ) : (
                    <>Ver mais detalhes <ChevronDown className="h-3.5 w-3.5" /></>
                  )}
                </button>

                <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
                  Cadastro: {orgCreatedAt(org.created_at)}
                </p>
              </div>
            )
          })}
        </div>
      </div>

      {/* Desktop/tablet: tabela tradicional */}
      <div className="hidden md:block">
        <div className="flex items-center justify-end border-b border-gray-200 px-6 py-2 dark:border-gray-800">
          <button
            type="button"
            onClick={() => setShowExtraColumns((v) => !v)}
            className="flex items-center gap-1 text-xs font-medium text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
          >
            {showExtraColumns ? (
              <>Ocultar colunas extras <ChevronUp className="h-3.5 w-3.5" /></>
            ) : (
              <>Mostrar mais colunas (Ticket médio, Estoque, Ativação, Último acesso) <ChevronDown className="h-3.5 w-3.5" /></>
            )}
          </button>
        </div>
        <div className="overflow-x-auto">
        <table className="w-full">
          <thead className="bg-gray-50 dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700">
            <tr>
              <th className="px-6 py-3 text-left">
                <input
                  id="org-select-all-table"
                  type="checkbox"
                  checked={selectedOrgs.length === organizations.length}
                  onChange={toggleSelectAll}
                  className="rounded border-gray-300 dark:border-gray-700"
                />
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                Organização
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                Plano
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                Status
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                Uso
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                Usuários
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                Clientes
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                OS
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                MRR
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                Últ. atividade
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                Conclusão OS
              </th>
              {showExtraColumns && (
                <>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                    Ticket Médio
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                    Estoque
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                    Ativação
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                    Último acesso
                  </th>
                </>
              )}
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                Cadastro
              </th>
              <th className="sticky right-0 z-10 bg-gray-50 px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider shadow-[-4px_0_4px_-2px_rgba(0,0,0,0.05)] dark:bg-gray-800 dark:text-gray-400">
                Ações
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
            {organizations.map((org) => (
              <tr
                key={org.id}
                className="group hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
              >
                <td className="px-6 py-4">
                  <input
                    id={`org-select-table-${org.id}`}
                    type="checkbox"
                    checked={selectedOrgs.includes(org.id)}
                    onChange={() => toggleSelectOrg(org.id)}
                    className="rounded border-gray-300 dark:border-gray-700"
                  />
                </td>
                <td className="px-6 py-4">
                  <div>
                    <p className="font-medium text-gray-900 dark:text-white">{org.name}</p>
                    <p className="text-sm text-gray-500 dark:text-gray-400">{orgIdShort(org.id)}</p>
                  </div>
                </td>
                <td className="px-6 py-4">
                  <PlanBadge plan={org.plan} />
                </td>
                <td className="px-6 py-4">
                  <StateBadge state={org.state} />
                </td>
                <td className="px-6 py-4">
                  <UsageBadge usage={org.usage_level} />
                </td>
                <td className="px-6 py-4 text-sm text-gray-900 dark:text-white">
                  {org.users_count}
                </td>
                <td className="px-6 py-4 text-sm text-gray-900 dark:text-white">
                  {org.clients_count}
                </td>
                <td className="px-6 py-4 text-sm text-gray-900 dark:text-white">
                  {org.orders_count}
                </td>
                <td className="px-6 py-4 text-sm font-medium text-gray-900 dark:text-white">
                  {orgMrr(org.mrr)}
                </td>
                <td className={`px-6 py-4 text-sm ${lastActivityLabel(org.days_since_last_activity).className}`}>
                  {lastActivityLabel(org.days_since_last_activity).text}
                </td>
                <td className={`px-6 py-4 text-sm ${completionRateLabel(org.completion_rate).className}`}>
                  {completionRateLabel(org.completion_rate).text}
                </td>
                {showExtraColumns && (
                  <>
                    <td className="px-6 py-4 text-sm text-gray-900 dark:text-white">
                      {orgAvgOrderValue(org.avg_order_value)}
                    </td>
                    <td className="px-6 py-4 text-sm text-gray-900 dark:text-white">
                      {orgStockUsage(org.plan, org.products_count, org.stock_entries_count)}
                    </td>
                    <td className={`px-6 py-4 text-sm ${timeToActivationLabel(org.time_to_activation_days).className}`}>
                      {timeToActivationLabel(org.time_to_activation_days).text}
                    </td>
                    <td className={`px-6 py-4 text-sm ${lastSeenLabel(org.last_seen_at).className}`}>
                      {lastSeenLabel(org.last_seen_at).text}
                    </td>
                  </>
                )}
                <td className="px-6 py-4 text-sm text-gray-500 dark:text-gray-400">
                  {orgCreatedAt(org.created_at)}
                </td>
                <td className="sticky right-0 z-10 bg-white px-6 py-4 text-right shadow-[-4px_0_4px_-2px_rgba(0,0,0,0.05)] group-hover:bg-gray-50 dark:bg-gray-900 dark:group-hover:bg-gray-800">
                  <div className="flex items-center justify-end gap-2">
                    <Button variant="ghost" size="sm" asChild>
                      <Link href={`/admin/organizations/${org.id}`}>
                        <Eye className="w-4 h-4" />
                      </Link>
                    </Button>
                    <Button variant="ghost" size="sm">
                      <Edit className="w-4 h-4" />
                    </Button>
                    <Button variant="ghost" size="sm">
                      <MoreHorizontal className="w-4 h-4" />
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>

      {/* Footer com paginação */}
      <div className="px-6 py-4 border-t border-gray-200 dark:border-gray-700 flex items-center justify-between">
        <p className="text-sm text-gray-600 dark:text-gray-400">
          Total: <span className="font-medium">{organizations.length}</span> organizações
        </p>
      </div>
    </div>
  )
}
