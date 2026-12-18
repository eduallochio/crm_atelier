'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { format } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import {
  Calendar,
  TrendingUp,
  Users,
  AlertTriangle,
  ArrowUpCircle,
  ArrowDownCircle,
  Loader2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { PlanBadge } from '@/components/admin/subscription-badge'
import { toast } from 'sonner'

interface SubscriptionTabProps {
  organization: {
    id: string
    name: string
    plan: string
    state: 'active' | 'trial' | 'cancelled' | 'suspended'
    created_at: string
    users_count: number
    clients_count: number
    mrr: number
  }
  onRefresh?: () => void
}

export function SubscriptionTab({ organization, onRefresh }: SubscriptionTabProps) {
  const [loadingPlan, setLoadingPlan] = useState(false)
  const [showUpgradeDialog, setShowUpgradeDialog] = useState(false)
  const [upgradeCycle, setUpgradeCycle] = useState<'MONTHLY' | 'YEARLY'>('MONTHLY')
  const [upgradeAmount, setUpgradeAmount] = useState('')
  // true assim que o admin edita o valor manualmente — depois disso, trocar
  // o ciclo não deve mais sobrescrever o que foi digitado (ex: desconto
  // negociado à parte)
  const [amountTouched, setAmountTouched] = useState(false)
  const [upgradePaymentMethod, setUpgradePaymentMethod] = useState('')
  const [upgradeNotes, setUpgradeNotes] = useState('')

  // Preço real do plano Pro — pré-preenche o valor do upgrade manual, editável
  // pra cobrir desconto negociado à parte
  const { data: dbPlans } = useQuery<{ slug: string; price: number; price_annual: number | null }[]>({
    queryKey: ['admin-plans'],
    queryFn: async () => {
      const res = await fetch('/api/admin/plans')
      if (!res.ok) return []
      return res.json()
    },
    staleTime: 10 * 60 * 1000,
  })
  const proPlan = dbPlans?.find((p) => p.slug === 'pro')

  function openUpgradeDialog() {
    setUpgradeCycle('MONTHLY')
    setUpgradeAmount(proPlan ? String(proPlan.price) : '')
    setAmountTouched(false)
    setUpgradePaymentMethod('')
    setUpgradeNotes('')
    setShowUpgradeDialog(true)
  }

  function onCycleChange(cycle: 'MONTHLY' | 'YEARLY') {
    setUpgradeCycle(cycle)
    if (!proPlan || amountTouched) return
    setUpgradeAmount(String(cycle === 'YEARLY' ? (proPlan.price_annual ?? proPlan.price) : proPlan.price))
  }

  async function confirmManualUpgrade() {
    if (!upgradePaymentMethod.trim()) {
      toast.error('Informe a forma de pagamento')
      return
    }
    setLoadingPlan(true)
    try {
      const res = await fetch(`/api/admin/organizations/${organization.id}/plan`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          plan: 'pro',
          cycle: upgradeCycle,
          amount: upgradeAmount ? Number(upgradeAmount) : undefined,
          payment_method: upgradePaymentMethod,
          notes: upgradeNotes,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? 'Erro ao alterar plano')
      toast.success('Plano alterado para pro')
      setShowUpgradeDialog(false)
      onRefresh?.()
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setLoadingPlan(false)
    }
  }

  async function downgradeToFree() {
    setLoadingPlan(true)
    try {
      const res = await fetch(`/api/admin/organizations/${organization.id}/plan`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan: 'free' }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? 'Erro ao alterar plano')
      toast.success('Plano alterado para free')
      onRefresh?.()
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setLoadingPlan(false)
    }
  }
  // Limites reais por plano (alinhado com lib/plan-limits.ts)
  const isFree = organization.plan === 'free'
  const planLimits = {
    users:   isFree ? 2   : null,
    clients: isFree ? 50  : null,
    orders:  isFree ? 100 : null,
  }

  const usersPercent   = planLimits.users   ? Math.min((organization.users_count   / planLimits.users)   * 100, 100) : Math.min(organization.users_count   * 10, 100)
  const clientsPercent = planLimits.clients ? Math.min((organization.clients_count / planLimits.clients) * 100, 100) : Math.min(organization.clients_count * 2,  100)

  return (
    <div className="space-y-6">
      {/* Plano Atual */}
      <div className="bg-linear-to-br from-blue-50 to-purple-50 dark:from-blue-950 dark:to-purple-950 rounded-lg border border-blue-200 dark:border-blue-800 p-6">
        <div className="flex items-start justify-between mb-6">
          <div>
            <h3 className="text-2xl font-bold text-gray-900 dark:text-white mb-2 flex items-center gap-3">
              Plano Atual
              <PlanBadge plan={organization.plan} />
            </h3>
            <p className="text-gray-600 dark:text-gray-400">
              {organization.state === 'trial' && 'Trial ativo - '}
              {organization.plan === 'free'
                ? 'Plano gratuito com recursos limitados'
                : 'Plano profissional com recursos completos'}
            </p>
          </div>
          <div className="text-right">
            <p className="text-3xl font-bold text-gray-900 dark:text-white">
              {organization.mrr > 0 ? `R$ ${organization.mrr.toFixed(2)}` : 'Grátis'}
            </p>
            <p className="text-sm text-gray-600 dark:text-gray-400">por mês</p>
          </div>
        </div>

        <div className="flex gap-3 flex-wrap">
          {organization.plan === 'free' && (
            <Button
              className="gap-2"
              disabled={loadingPlan}
              onClick={openUpgradeDialog}
              title="Ativa o Pro com data de renovação e bônus de 60 dias — use após confirmar um pagamento feito fora do Asaas (ex: Pix direto + comprovante por WhatsApp)"
            >
              {loadingPlan ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowUpCircle className="w-4 h-4" />}
              Upgrade para Pro
            </Button>
          )}
          {organization.plan === 'pro' && (
            <Button variant="outline" className="gap-2" disabled={loadingPlan} onClick={downgradeToFree}>
              {loadingPlan ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowDownCircle className="w-4 h-4" />}
              Downgrade para Free
            </Button>
          )}
        </div>
      </div>


      {/* Uso de Recursos */}
      <div className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-800 p-6">
        <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
          <TrendingUp className="w-5 h-5" />
          Uso de Recursos
        </h3>
        <div className="space-y-6">
          {/* Usuários */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-gray-600 dark:text-gray-400" />
                <span className="text-sm font-medium text-gray-900 dark:text-white">
                  Usuários
                </span>
              </div>
              <span className="text-sm text-gray-600 dark:text-gray-400">
                {organization.users_count} / {planLimits.users ?? 'Ilimitado'}
              </span>
            </div>
            <div className="h-3 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
              <div 
                className={`h-full transition-all ${
                  usersPercent >= 90 
                    ? 'bg-red-600 dark:bg-red-400' 
                    : usersPercent >= 70 
                    ? 'bg-yellow-600 dark:bg-yellow-400'
                    : 'bg-blue-600 dark:bg-blue-400'
                }`}
                style={{ width: `${usersPercent}%` }}
              />
            </div>
            {usersPercent >= 90 && planLimits.users !== null && (
              <p className="text-xs text-red-600 dark:text-red-400 mt-1 flex items-center gap-1">
                <AlertTriangle className="w-3 h-3" />
                Limite quase atingido. Considere fazer upgrade.
              </p>
            )}
          </div>

          {/* Clientes */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-gray-600 dark:text-gray-400" />
                <span className="text-sm font-medium text-gray-900 dark:text-white">
                  Clientes
                </span>
              </div>
              <span className="text-sm text-gray-600 dark:text-gray-400">
                {organization.clients_count} / {planLimits.clients ?? 'Ilimitado'}
              </span>
            </div>
            <div className="h-3 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
              <div 
                className={`h-full transition-all ${
                  clientsPercent >= 90 
                    ? 'bg-red-600 dark:bg-red-400' 
                    : clientsPercent >= 70 
                    ? 'bg-yellow-600 dark:bg-yellow-400'
                    : 'bg-green-600 dark:bg-green-400'
                }`}
                style={{ width: `${clientsPercent}%` }}
              />
            </div>
            {clientsPercent >= 90 && planLimits.clients !== null && (
              <p className="text-xs text-red-600 dark:text-red-400 mt-1 flex items-center gap-1">
                <AlertTriangle className="w-3 h-3" />
                Limite quase atingido. Considere fazer upgrade.
              </p>
            )}
          </div>

        </div>
      </div>

      {/* Histórico de Mudanças */}
      <div className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-800 p-6">
        <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
          <Calendar className="w-5 h-5" />
          Histórico de Mudanças de Plano
        </h3>
        <div className="space-y-3">
          <div className="flex items-center justify-between p-3 bg-gray-50 dark:bg-gray-800 rounded-lg">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-blue-100 dark:bg-blue-950 rounded-lg">
                <TrendingUp className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              </div>
              <div>
                <p className="font-medium text-gray-900 dark:text-white">
                  Plano {organization.plan} ativado
                </p>
                <p className="text-sm text-gray-600 dark:text-gray-400">
                  {organization.created_at ? format(new Date(organization.created_at), "dd/MM/yyyy 'às' HH:mm", { locale: ptBR }) : '—'}
                </p>
              </div>
            </div>
            <PlanBadge plan={organization.plan} />
          </div>
        </div>
      </div>

      {/* Dialog de upgrade manual — registra como o pagamento foi feito
          (manual_payments) pra aparecer em /admin/billing junto das faturas
          reais do Asaas, já que esse pagamento nunca passa pelo gateway */}
      <AlertDialog open={showUpgradeDialog} onOpenChange={setShowUpgradeDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Ativar Pro manualmente</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-4">
                <p>
                  Use após confirmar um pagamento recebido fora do Asaas
                  (ex: Pix direto pro CNPJ + comprovante por WhatsApp).
                </p>
                <div className="space-y-2">
                  <Label>Ciclo</Label>
                  <Select value={upgradeCycle} onValueChange={(v) => onCycleChange(v as 'MONTHLY' | 'YEARLY')}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="MONTHLY">Mensal</SelectItem>
                      <SelectItem value="YEARLY">Anual</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>Valor recebido (R$)</Label>
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    value={upgradeAmount}
                    onChange={(e) => { setUpgradeAmount(e.target.value); setAmountTouched(true) }}
                    placeholder={proPlan ? undefined : 'Carregando preço do plano...'}
                  />
                </div>
                <div className="space-y-2">
                  <Label>Forma de pagamento</Label>
                  <Input
                    value={upgradePaymentMethod}
                    onChange={(e) => setUpgradePaymentMethod(e.target.value)}
                    placeholder="Ex: Pix direto, Depósito, Dinheiro"
                    autoFocus
                  />
                </div>
                <div className="space-y-2">
                  <Label>Observação (opcional)</Label>
                  <Textarea
                    value={upgradeNotes}
                    onChange={(e) => setUpgradeNotes(e.target.value)}
                    placeholder="Ex: comprovante enviado por WhatsApp em 18/12"
                    rows={2}
                  />
                </div>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={!upgradePaymentMethod.trim() || loadingPlan}
              onClick={(e) => { e.preventDefault(); confirmManualUpgrade() }}
            >
              {loadingPlan ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
              Confirmar upgrade
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
