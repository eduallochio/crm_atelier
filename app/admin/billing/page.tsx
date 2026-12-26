'use client'

import { useState, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Header } from '@/components/layouts/header'
import { BillingMetricsGrid } from '@/components/admin/billing-metrics-grid'
import { RevenueChart } from '@/components/admin/revenue-chart'
import { InvoicesTable } from '@/components/admin/invoices-table'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Wallet, ChevronLeft, ChevronRight } from 'lucide-react'

interface DashboardData {
  totalOrganizations: number
  activeOrganizations: number
  overdueOrganizations: number
  cancelledOrganizations: number
  freePlanCount: number
  proPlanCount: number
  newThisMonth: number
  mrrTotal: number
  churnRate: number
  planPrices: Record<string, number>
}

interface AnalyticsData {
  monthly: { month: string; users: number; revenue: number; growth: number }[]
  churn: { rate: number; cancelled: number; total: number }
}

interface Invoice {
  id: string
  organizationName: string
  plan: string
  amount: number
  netAmount: number
  status: 'paid' | 'pending' | 'overdue' | 'failed'
  dueDate: string
  paidDate: string | null
  invoiceUrl: string | null
  // Pagamentos recebidos fora do Asaas (ex: Pix direto + comprovante por
  // WhatsApp) — ver app/api/admin/manual-payments/route.ts. Ausente nas
  // faturas reais do Asaas (source indefinido ali).
  source?: 'manual'
  paymentMethod?: string
  notes?: string | null
}

// Taxa de mensageria do Asaas (SMS/WhatsApp de notificação) — cobrada à parte,
// fora do objeto de pagamento da API, então não dá pra buscar automaticamente.
// Valor informado manualmente por Eduardo com base no painel Asaas.
const MESSAGING_FEE_PER_PAYMENT = 0.99

// Pertence ao mês selecionado pela data em que foi (ou deveria ter sido)
// paga — paidDate quando já paga, senão dueDate (pendente/vencida aparece
// no mês do vencimento, não "solta" fora de qualquer período). Intencional:
// "Total Recebido" responde "quanto entrou nesse mês", não "quanto venceu
// nesse mês" — uma fatura paga com atraso (ex: vence em novembro, paga em
// dezembro) aparece em dezembro, não em novembro, porque é lá que o
// dinheiro de fato entrou. Mesma fatura nunca aparece em dois meses ao
// mesmo tempo: só uma das duas datas é usada por vez (paidDate tem
// prioridade sempre que existe).
function inSelectedMonth(invoice: Invoice, month: Date): boolean {
  const d = new Date(invoice.paidDate ?? invoice.dueDate)
  return d.getFullYear() === month.getFullYear() && d.getMonth() === month.getMonth()
}

function MonthPicker({ month, onChange }: { month: Date; onChange: (d: Date) => void }) {
  const label = month.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
  const now = new Date()
  const isCurrentMonth = month.getFullYear() === now.getFullYear() && month.getMonth() === now.getMonth()
  return (
    <div className="flex items-center gap-2">
      <Button
        variant="outline"
        size="icon"
        aria-label="Mês anterior"
        onClick={() => onChange(new Date(month.getFullYear(), month.getMonth() - 1, 1))}
      >
        <ChevronLeft className="h-4 w-4" />
      </Button>
      <span className="text-sm font-medium capitalize min-w-36 text-center">{label}</span>
      <Button
        variant="outline"
        size="icon"
        aria-label="Próximo mês"
        disabled={isCurrentMonth}
        onClick={() => onChange(new Date(month.getFullYear(), month.getMonth() + 1, 1))}
      >
        <ChevronRight className="h-4 w-4" />
      </Button>
    </div>
  )
}

function useBillingData() {
  return useQuery<DashboardData>({
    queryKey: ['admin-billing-dashboard'],
    queryFn: async () => {
      const res = await fetch('/api/admin/dashboard')
      if (!res.ok) throw new Error('Erro ao carregar dados')
      return res.json()
    },
    staleTime: 60_000,
  })
}

function useAnalyticsData() {
  return useQuery<AnalyticsData>({
    queryKey: ['admin-billing-analytics'],
    queryFn: async () => {
      const res = await fetch('/api/admin/analytics')
      if (!res.ok) throw new Error('Erro ao carregar analytics')
      return res.json()
    },
    staleTime: 60_000,
  })
}

function useInvoicesData() {
  return useQuery<Invoice[]>({
    queryKey: ['admin-invoices'],
    queryFn: async () => {
      const res = await fetch('/api/admin/invoices')
      if (!res.ok) throw new Error('Erro ao carregar faturas')
      return res.json()
    },
    staleTime: 60_000,
  })
}

function useManualPaymentsData() {
  return useQuery<Invoice[]>({
    queryKey: ['admin-manual-payments'],
    queryFn: async () => {
      const res = await fetch('/api/admin/manual-payments')
      if (!res.ok) return []
      return res.json()
    },
    staleTime: 60_000,
  })
}

export default function AdminBillingPage() {
  const { data: dashboard, isLoading: dashLoading } = useBillingData()
  const { data: analytics, isLoading: analyticsLoading } = useAnalyticsData()
  const { data: asaasInvoices, isLoading: invoicesLoading } = useInvoicesData()
  const { data: manualPayments, isLoading: manualLoading } = useManualPaymentsData()

  const isLoading = dashLoading || analyticsLoading || invoicesLoading || manualLoading
  const invoices = [...(asaasInvoices ?? []), ...(manualPayments ?? [])]

  // Mês selecionado (1º dia do mês) — filtra "Total Recebido" e a lista de
  // faturas; MRR continua sempre o valor atual recorrente, sem filtro de
  // período (ver plano/decisão: MRR não é soma histórica)
  const [selectedMonth, setSelectedMonth] = useState(() => {
    const now = new Date()
    return new Date(now.getFullYear(), now.getMonth(), 1)
  })
  const monthInvoices = useMemo(
    () => invoices.filter((inv) => inSelectedMonth(inv, selectedMonth)),
    [invoices, selectedMonth]
  )
  // Ano incluído mesmo no rótulo curto — sem isso, dezembro/2026 e
  // dezembro/2027 ficariam indistinguíveis ao navegar entre anos
  const monthLabel = selectedMonth.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })

  const metrics = [
    {
      title: 'MRR',
      value: dashboard ? `R$ ${dashboard.mrrTotal.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : 'R$ 0',
      change: `${dashboard?.proPlanCount ?? 0} org pro`,
      trend: 'up' as const,
      icon: 'DollarSign',
      color: 'green' as const,
    },
    {
      title: 'Novas Este Mês',
      value: String(dashboard?.newThisMonth ?? 0),
      change: `${dashboard?.totalOrganizations ?? 0} total`,
      trend: 'up' as const,
      icon: 'TrendingUp',
      color: 'blue' as const,
    },
    {
      title: 'Orgs Ativas',
      value: String(dashboard?.activeOrganizations ?? 0),
      change: `${dashboard?.overdueOrganizations ?? 0} em atraso`,
      trend: 'up' as const,
      icon: 'AlertTriangle',
      color: 'yellow' as const,
    },
    {
      title: 'Churn Rate',
      value: `${dashboard?.churnRate ?? 0}%`,
      change: `${dashboard?.cancelledOrganizations ?? 0} canceladas`,
      trend: 'down' as const,
      icon: 'AlertCircle',
      color: 'red' as const,
    },
  ]

  const revenueChartData = (analytics?.monthly ?? []).map(m => ({
    month: m.month,
    revenue: m.revenue,
    forecast: 0,
  }))

  const paidInvoices = monthInvoices.filter((inv) => inv.status === 'paid')
  const totalReceivedNet = paidInvoices.reduce((sum, inv) => sum + inv.netAmount, 0)
  // Taxa de mensageria é cobrada só pelo Asaas (SMS/WhatsApp de notificação
  // por cobrança) — pagamentos manuais (source: 'manual') nunca passam pelo
  // gateway, então não geram essa taxa
  const messagingFeeCount = paidInvoices.filter((inv) => inv.source !== 'manual').length
  const totalMessagingFees = messagingFeeCount * MESSAGING_FEE_PER_PAYMENT
  const totalReceivedAfterMessaging = totalReceivedNet - totalMessagingFees

  const churn = analytics?.churn
  const churnTotal = churn?.total ?? 0
  const churnCancelled = churn?.cancelled ?? 0
  const churnActive = churnTotal - churnCancelled
  const pctActive    = churnTotal > 0 ? Math.round((churnActive    / churnTotal) * 100) : 0
  const pctCancelled = churnTotal > 0 ? Math.round((churnCancelled / churnTotal) * 100) : 0

  return (
    <div>
      <Header title="Faturamento Global" description="Gestão financeira e faturamento" />

      <div className="p-6 space-y-6">
        {isLoading ? (
          <div className="flex items-center justify-center py-24">
            <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
          </div>
        ) : (
          <>
            <BillingMetricsGrid metrics={metrics} />

            <div className="flex items-center justify-between">
              <h2 className="text-sm font-medium text-muted-foreground">Período</h2>
              <MonthPicker month={selectedMonth} onChange={setSelectedMonth} />
            </div>

            <Card className="p-6 bg-gradient-to-br from-emerald-50 to-card dark:from-emerald-950/20 dark:to-card border-emerald-200 dark:border-emerald-900">
              <div className="flex items-center gap-4">
                <div className="p-3 rounded-lg bg-emerald-100 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400">
                  <Wallet className="h-6 w-6" />
                </div>
                <div className="flex-1">
                  <p className="text-sm text-muted-foreground">Total Recebido em {monthLabel} (líquido, já com taxa Asaas descontada)</p>
                  <p className="text-3xl font-bold text-emerald-600 dark:text-emerald-400">
                    R$ {totalReceivedAfterMessaging.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">
                    R$ {totalReceivedNet.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} pós-processamento
                    {' − '}
                    R$ {totalMessagingFees.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} de mensageria
                    {' '}({messagingFeeCount} {messagingFeeCount === 1 ? 'cobrança' : 'cobranças'} × R$ {MESSAGING_FEE_PER_PAYMENT.toFixed(2)})
                  </p>
                </div>
              </div>
            </Card>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <RevenueChart data={revenueChartData} />

              <Card className="p-6">
                <h3 className="text-lg font-semibold mb-4">Distribuição de Status</h3>
                <div className="space-y-4">
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-sm font-medium">Organizações Ativas</span>
                      <span className="text-sm text-muted-foreground">{churnActive} ({pctActive}%)</span>
                    </div>
                    <div className="h-3 bg-muted rounded-full overflow-hidden">
                      <div className="h-full bg-green-500 rounded-full transition-all" style={{ width: `${pctActive}%` }} />
                    </div>
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-sm font-medium">Plano Free</span>
                      <span className="text-sm text-muted-foreground">
                        {dashboard?.freePlanCount ?? 0} ({churnTotal > 0 ? Math.round(((dashboard?.freePlanCount ?? 0) / churnTotal) * 100) : 0}%)
                      </span>
                    </div>
                    <div className="h-3 bg-muted rounded-full overflow-hidden">
                      <div
                        className="h-full bg-blue-400 rounded-full transition-all"
                        style={{ width: churnTotal > 0 ? `${Math.round(((dashboard?.freePlanCount ?? 0) / churnTotal) * 100)}%` : '0%' }}
                      />
                    </div>
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-sm font-medium">Canceladas</span>
                      <span className="text-sm text-muted-foreground">{churnCancelled} ({pctCancelled}%)</span>
                    </div>
                    <div className="h-3 bg-muted rounded-full overflow-hidden">
                      <div className="h-full bg-red-500 rounded-full transition-all" style={{ width: `${pctCancelled}%` }} />
                    </div>
                  </div>
                </div>
              </Card>
            </div>

            <InvoicesTable invoices={monthInvoices} />
          </>
        )}
      </div>
    </div>
  )
}
