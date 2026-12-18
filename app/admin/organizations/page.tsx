'use client'

import { useEffect, useState, useCallback } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Plus, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { OrganizationTable } from '@/components/admin/organization-table'
import { BulkActionsModal } from '@/components/admin/bulk-actions-modal'
import { BRAZIL_STATES } from '@/lib/brazil-states'

interface Organization {
  id: string
  name: string
  plan: string
  uf: string | null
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

export default function OrganizationsPage() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [organizations, setOrganizations] = useState<Organization[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [searchTerm, setSearchTerm] = useState('')
  const [planFilter, setPlanFilter] = useState<string>('all')
  const [stateFilter, setStateFilter] = useState<string>('all')
  const [usageFilter, setUsageFilter] = useState<string>('all')
  // Sincronizado com ?uf=SP (vindo do clique no mapa em /admin/analytics)
  // pelo useEffect abaixo — nome diferente de stateFilter de propósito:
  // este é a UF geográfica (organizations.state no banco), stateFilter é
  // o status da assinatura.
  const [ufFilter, setUfFilter] = useState<string>('all')
  const [selectedOrgs, setSelectedOrgs] = useState<string[]>([])

  const fetchOrganizations = useCallback(async () => {
    setLoading(true)
    setError(false)
    try {
      const res = await fetch('/api/admin/organizations')
      if (!res.ok) throw new Error('Erro ao buscar organizações')
      const data = await res.json()
      setOrganizations(data)
    } catch (err) {
      console.error('Erro ao buscar organizações:', err)
      setError(true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchOrganizations()
  }, [fetchOrganizations])

  // Sincroniza com ?uf= a cada navegação (ex: clicar em outro estado no
  // mapa de /admin/analytics enquanto já está nesta página) — o useState
  // inicial só lê a URL na primeira montagem, sem isso o filtro travaria
  // no primeiro valor.
  useEffect(() => {
    const raw = searchParams.get('uf')
    if (!raw) { setUfFilter('all'); return }
    setUfFilter(raw.toLowerCase() === '__none__' ? '__none__' : raw.toUpperCase())
  }, [searchParams])

  // Filtrar organizações
  const filteredOrganizations = organizations.filter((org) => {
    const matchesSearch = org.name.toLowerCase().includes(searchTerm.toLowerCase())
    const matchesPlan = planFilter === 'all' || org.plan === planFilter
    const matchesState = stateFilter === 'all' || org.state === stateFilter
    const matchesUsage = usageFilter === 'all' || org.usage_level === usageFilter
    const matchesUf = ufFilter === 'all' || (ufFilter === '__none__' ? !org.uf : org.uf === ufFilter)
    return matchesSearch && matchesPlan && matchesState && matchesUsage && matchesUf
  })

  const handleSendEmail = async (subject: string, message: string) => {
    // TODO: Implementar integração com serviço de email
    console.log('Enviando email para:', selectedOrgs)
    console.log('Assunto:', subject)
    console.log('Mensagem:', message)
    alert(`Email enviado para ${selectedOrgs.length} organização(ões)!`)
    setSelectedOrgs([])
  }

  const handleExport = () => {
    const selectedOrgData = organizations.filter((org) => selectedOrgs.includes(org.id))
    
    // Criar CSV
    const headers = ['ID', 'Nome', 'Plano', 'Status', 'Uso', 'Usuários', 'Clientes', 'OS', 'MRR', 'Dias desde última atividade', 'Taxa de conclusão de OS (%)', 'Ticket médio', 'Produtos em estoque', 'Entradas de estoque', 'Dias até primeira ativação', 'Último acesso', 'Cadastro']
    const rows = selectedOrgData.map((org) => [
      org.id,
      org.name,
      org.plan,
      org.state,
      org.usage_level,
      org.users_count.toString(),
      org.clients_count.toString(),
      org.orders_count.toString(),
      org.mrr.toString(),
      org.days_since_last_activity?.toString() ?? '',
      org.completion_rate !== null ? (org.completion_rate * 100).toFixed(1) : '',
      org.avg_order_value !== null ? org.avg_order_value.toFixed(2) : '',
      org.plan === 'free' ? '' : org.products_count.toString(),
      org.plan === 'free' ? '' : org.stock_entries_count.toString(),
      org.time_to_activation_days?.toString() ?? '',
      org.last_seen_at ? new Date(org.last_seen_at).toLocaleDateString('pt-BR') : '',
      new Date(org.created_at).toLocaleDateString('pt-BR'),
    ])

    const csv = [headers, ...rows].map((row) => row.join(',')).join('\n')
    
    // Download
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = `organizacoes_${new Date().toISOString().split('T')[0]}.csv`
    link.click()
    
    setSelectedOrgs([])
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-gray-900 dark:text-white">Organizações</h1>
          <p className="text-gray-600 dark:text-gray-400 mt-2">
            Gerencie todas as organizações da plataforma
          </p>
        </div>
        <Button onClick={() => router.push('/admin/organizations/new')}>
          <Plus className="w-4 h-4 mr-2" />
          Nova Organização
        </Button>
      </div>

      {/* Erro de carregamento */}
      {error && (
        <div className="flex items-center justify-between bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 rounded-lg p-4">
          <p className="text-sm text-red-700 dark:text-red-400">Erro ao carregar organizações. Verifique sua conexão.</p>
          <button onClick={fetchOrganizations} className="text-sm font-medium text-red-700 dark:text-red-400 underline ml-4">Tentar novamente</button>
        </div>
      )}

      {/* Filtros e Busca */}
      <div className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-800 p-4">
        <div className="grid grid-cols-1 md:grid-cols-6 gap-4">
          {/* Busca */}
          <div className="md:col-span-2">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-gray-400" />
              <Input
                type="search"
                placeholder="Buscar por nome..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-10"
              />
            </div>
          </div>

          {/* Filtro por Plano */}
          <div>
            <select
              value={planFilter}
              onChange={(e) => setPlanFilter(e.target.value)}
              className="w-full h-10 px-3 rounded-md border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 text-gray-900 dark:text-white"
            >
              <option value="all">Todos os planos</option>
              <option value="free">Free</option>
              <option value="pro">Pro</option>
              <option value="enterprise">Enterprise</option>
            </select>
          </div>

          {/* Filtro por Status */}
          <div>
            <select
              value={stateFilter}
              onChange={(e) => setStateFilter(e.target.value)}
              className="w-full h-10 px-3 rounded-md border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 text-gray-900 dark:text-white"
            >
              <option value="all">Todos os status</option>
              <option value="active">Ativo</option>
              <option value="trial">Trial</option>
              <option value="cancelled">Cancelado</option>
              <option value="suspended">Suspenso</option>
            </select>
          </div>

          {/* Filtro por Uso real */}
          <div>
            <select
              value={usageFilter}
              onChange={(e) => setUsageFilter(e.target.value)}
              className="w-full h-10 px-3 rounded-md border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 text-gray-900 dark:text-white"
            >
              <option value="all">Todos os níveis de uso</option>
              <option value="active">Em uso</option>
              <option value="setup_only">Só cadastro</option>
              <option value="no_activity">Sem atividade</option>
            </select>
          </div>

          {/* Filtro por UF (geográfico) — preenchido via clique no mapa de
              /admin/analytics (?uf=SP) ou manualmente aqui */}
          <div>
            <select
              value={ufFilter}
              onChange={(e) => setUfFilter(e.target.value)}
              className="w-full h-10 px-3 rounded-md border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 text-gray-900 dark:text-white"
            >
              <option value="all">Todos os estados</option>
              <option value="__none__">Sem localização cadastrada</option>
              {BRAZIL_STATES.map((s) => (
                <option key={s.uf} value={s.uf}>{s.name}</option>
              ))}
            </select>
          </div>
        </div>

        {/* Ações em Massa */}
        {selectedOrgs.length > 0 && (
          <div className="mt-4">
            <BulkActionsModal
              selectedCount={selectedOrgs.length}
              onClose={() => setSelectedOrgs([])}
              onSendEmail={handleSendEmail}
              onExport={handleExport}
            />
          </div>
        )}
      </div>

      {/* Tabela */}
      <OrganizationTable
        organizations={filteredOrganizations}
        loading={loading}
        selectedOrgs={selectedOrgs}
        onSelectOrgs={setSelectedOrgs}
        onRefresh={fetchOrganizations}
      />
    </div>
  )
}
